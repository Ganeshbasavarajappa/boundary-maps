"""Emergency numbers by country for the app's "Get help" sheet, from Google's libphonenumber short-number data
(Apache 2.0), which phone makers use to recognise emergency calls. Writes {ISO2: ["112", "100", ...]}, the number
most people there know first at the front. Run at deploy time:
    python pipeline/emergency_numbers.py web/emergency.json"""
import json, re, subprocess, sys
import xml.etree.ElementTree as ET
try:
    import re._parser as sre_parse   # Python 3.11+
except ImportError:                  # pragma: no cover
    import sre_parse

URL = "https://raw.githubusercontent.com/google/libphonenumber/master/resources/ShortNumberMetadata.xml"
# 112 comes first wherever it works. These countries' own main number comes first instead (used only if the data has it).
FIRST = {**{cc: "911" for cc in ["US", "CA", "MX", "PH", "SA", "AR", "VE", "EC", "CR", "DO", "UY", "PY", "PA", "HN", "SV"]},
         **{cc: "999" for cc in ["GB", "HK", "MY", "SG", "BD", "AE", "BH", "QA"]},
         "AU": "000", "NZ": "111", "BR": "190",
         "OM": "9999",   # Royal Oman Police: "Emergency number is 9999, not 112" (Oman Observer)
         "CO": "123"}    # Línea 123, Colombia's single emergency number (NUSE)
# national numbers that libphonenumber's emergency data doesn't list yet, each checked against an official source
ADD = {"HN": ["911"],    # Sistema Nacional de Emergencias 911, created by law in 2015 (La Gaceta 3,828)
       "NG": ["112"]}    # Nigerian Communications Commission's toll-free national emergency number
PREFER = ["112"]
# what each number is for, where we are sure (libphonenumber doesn't say)
LABELS = {
    "IN": {"112": "All emergencies", "100": "Police", "101": "Fire", "102": "Ambulance", "108": "Ambulance"},
    "US": {"911": "All emergencies"}, "CA": {"911": "All emergencies"}, "GB": {"999": "All emergencies", "112": "All emergencies"},
    "AU": {"000": "All emergencies", "112": "From mobiles"}, "NZ": {"111": "All emergencies"},
    "FR": {"112": "All emergencies", "15": "Medical", "17": "Police", "18": "Fire"}, "DE": {"112": "Fire, ambulance", "110": "Police"},
    "IT": {"112": "All emergencies", "113": "Police", "115": "Fire", "118": "Medical"}, "JP": {"110": "Police", "119": "Fire, ambulance"},
    "CN": {"110": "Police", "119": "Fire", "120": "Ambulance"}, "KR": {"112": "Police", "119": "Fire, ambulance"},
    "TW": {"110": "Police", "119": "Fire, ambulance"}, "BR": {"190": "Police", "192": "Ambulance", "193": "Fire"},
    "ZA": {"10111": "Police", "10177": "Ambulance", "112": "From mobiles"}, "RU": {"112": "All emergencies", "101": "Fire", "102": "Police", "103": "Ambulance"},
    "TH": {"191": "Police", "199": "Fire", "1669": "Ambulance"}, "SG": {"999": "Police", "995": "Ambulance, fire"},
    "AE": {"999": "Police", "998": "Ambulance", "997": "Fire"}, "EG": {"122": "Police", "123": "Ambulance", "180": "Fire"},
    "NP": {"100": "Police", "101": "Fire", "102": "Ambulance"},
    "OM": {"9999": "All emergencies"}, "CO": {"123": "All emergencies"}, "HN": {"911": "All emergencies"},
    "NG": {"112": "All emergencies"},
}
COMMON = ["112", "911", "999", "000", "111", "110", "119", "100", "101", "102", "108", "15", "17", "18", "190", "192", "193",
          "997", "998", "113", "114", "115", "122", "123", "117", "118", "120", "10111", "10177", "1122"]


def expand(pattern: str, limit: int = 40) -> list[str]:
    """Every number a libphonenumber pattern matches (emergency patterns are small, finite regexes)."""
    def seq(items):
        outs = [""]
        for op, av in items:
            alts = node(str(op), av)
            outs = [a + b for a in outs for b in alts]
            if len(outs) > limit:
                raise ValueError("too many")
        return outs

    def node(op, av):
        if op == "LITERAL":
            return [chr(av)]
        if op == "IN":
            chars = []
            for o, a in av:
                if str(o) == "LITERAL":
                    chars.append(chr(a))
                elif str(o) == "RANGE":
                    chars += [chr(c) for c in range(a[0], a[1] + 1)]
                else:
                    raise ValueError(str(o))
            return chars
        if op == "SUBPATTERN":
            return seq(av[-1])
        if op == "BRANCH":
            return [s for b in av[1] for s in seq(b)]
        if op in ("MAX_REPEAT", "MIN_REPEAT"):
            lo, hi, sub = av
            if hi > 6:
                raise ValueError("unbounded repeat")
            base, outs = seq(sub), []
            for k in range(lo, hi + 1):
                parts = [""]
                for _ in range(k):
                    parts = [p + b for p in parts for b in base]
                outs += parts
            return outs
        raise ValueError(op)

    return seq(sre_parse.parse(pattern))


def main(out: str):
    xml = subprocess.run(["curl", "-fsSL", "--retry", "4", "--retry-delay", "5", URL], check=True, capture_output=True).stdout
    data = {}
    for t in ET.fromstring(xml).iter("territory"):
        cc, em = t.get("id"), t.find("emergency")
        if em is None or not cc or len(cc) != 2:
            continue
        pat = re.sub(r"\s+", "", em.findtext("nationalNumberPattern") or "")
        if not pat:
            continue
        try:
            nums = expand(pat)
        except ValueError:   # a pattern too big to list: keep the well-known numbers it accepts
            nums = [n for n in COMMON if re.fullmatch(pat, n)]
        ex = (em.findtext("exampleNumber") or "").strip()
        if ex and re.fullmatch(pat, ex):
            nums.append(ex)
        nums += ADD.get(cc, [])
        # the main number first, then the well-known ones, then three-digit numbers (legacy two-digit landline codes last)
        nums = sorted(set(nums), key=lambda n: (n != FIRST.get(cc), PREFER.index(n) if n in PREFER else len(PREFER), len(n) != 3, len(n), n))
        if nums:
            data[cc] = nums[:8]
    labels = {cc: {n: t for n, t in m.items() if n in data.get(cc, [])} for cc, m in LABELS.items()}
    with open(out, "w") as f:
        json.dump({"source": "Google libphonenumber ShortNumberMetadata (Apache 2.0)", "numbers": data, "labels": {k: v for k, v in labels.items() if v}},
                  f, separators=(",", ":"), sort_keys=True)
    print(f"{len(data)} countries -> {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "web/emergency.json")
