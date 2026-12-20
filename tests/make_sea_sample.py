"""Synthetic Marine Regions WFS output around south India, so the sea layer can be built and tested offline.
usage: python tests/make_sea_sample.py build/raw   (needs build/raw/SOI_States.parquet from a normal build)
then:  python pipeline/build.py --only sea         (uses the files in build/raw instead of downloading)"""
import json, sys
import geopandas as gpd, shapely
from shapely.geometry import box, LineString, mapping
raw = sys.argv[1]
st = gpd.read_parquet(f"{raw}/SOI_States.parquet").to_crs(4326)
ind = shapely.union_all(st.geometry.buffer(0).values)
lk = box(79.6, 5.9, 81.9, 9.85)  # stand-in for Sri Lanka's land
def fc(rows, path):
    json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": p, "geometry": mapping(g)} for p, g in rows]}, open(path, "w"))
ind_eez = shapely.union_all([box(66, 6.5, 79.3, 23.5), box(80.2, 10.3, 92, 22.5)]).difference(ind)
lk_eez = box(77, 2, 86, 10.3).difference(box(77, 6.5, 79.3, 10.3)).difference(lk)
ts_ind = ind.buffer(0.2).difference(ind).intersection(box(66, 6, 92, 24))
cz_ind = ind.buffer(0.4).difference(ind.buffer(0.2)).intersection(box(66, 6, 92, 24))
ts_lk = lk.buffer(0.2).difference(lk)
iw = box(72.3, 21.0, 72.9, 22.2).difference(ind)   # Gulf of Khambhat-ish
mv_eez = box(70.5, -1, 75.5, 6.4)                    # a Maldives-like EEZ with archipelagic waters inside
arch = box(72.7, 3.0, 73.8, 6.0)
high = box(55, -15, 100, 25).difference(shapely.union_all([ind_eez, lk_eez, box(86, 2, 88, 4), mv_eez, ind, lk]))
fc([({"mrgid": 8480, "geoname": "Indian Exclusive Economic Zone", "pol_type": "200NM", "territory1": "India", "sovereign1": "India", "sovereign2": None, "sovereign3": None}, ind_eez),
    ({"mrgid": 8346, "geoname": "Sri Lankan Exclusive Economic Zone", "pol_type": "200NM", "territory1": "Sri Lanka", "sovereign1": "Sri Lanka", "sovereign2": None, "sovereign3": None}, lk_eez),
    ({"mrgid": 48961, "geoname": "Joint regime area: Testland / India", "pol_type": "Joint regime", "territory1": "Testland", "sovereign1": "Testland", "sovereign2": "India", "sovereign3": None}, box(86, 2, 88, 4)),
    ({"mrgid": 8345, "geoname": "Maldivian Exclusive Economic Zone", "pol_type": "200NM", "territory1": "Maldives", "sovereign1": "Maldives", "sovereign2": None, "sovereign3": None}, mv_eez)],
   f"{raw}/mr_eez.geojson")
fc([({"mrgid": 49001, "geoname": "Indian 12 NM", "pol_type": "12NM", "territory1": "India", "sovereign1": "India"}, ts_ind),
    ({"mrgid": 49002, "geoname": "Sri Lankan 12 NM", "pol_type": "12NM", "territory1": "Sri Lanka", "sovereign1": "Sri Lanka"}, ts_lk)], f"{raw}/mr_eez_12nm.geojson")
fc([({"mrgid": 49101, "geoname": "Indian 24 NM", "pol_type": "24NM", "territory1": "India", "sovereign1": "India"}, cz_ind)], f"{raw}/mr_eez_24nm.geojson")
fc([({"mrgid": 49544, "geoname": "Indian Internal Waters", "pol_type": "Internal waters", "territory1": "India", "sovereign1": "India"}, iw)], f"{raw}/mr_eez_internal_waters.geojson")
fc([({"mrgid": 49579, "geoname": "Maldivian Archipelagic Waters", "pol_type": "Archipelagic waters", "territory1": "Maldives", "sovereign1": "Maldives"}, arch)], f"{raw}/mr_eez_archipelagic_waters.geojson")
fc([({"mrgid": 63203, "name": "High Seas"}, high)], f"{raw}/mr_high_seas.geojson")
L = [({"line_name": "Sri Lanka - India", "line_type": "Treaty", "doc_date": "1974-06-28Z"}, LineString([(79.3, 10.3), (79.55, 9.9), (79.5, 9.3), (79.2, 8.6), (78.6, 7.6), (77.6, 6.5)])),
     ({"line_name": "Sri Lanka - India", "line_type": "Treaty", "doc_date": "1976-03-23Z"}, LineString([(79.3, 10.3), (80.2, 10.3), (80.6, 11.0)])),
     ({"line_name": "India 200 NM", "line_type": "200 NM", "doc_date": "2017-03-28Z"}, LineString([(66, 21), (66.2, 14), (68.5, 8), (72.5, 6.5), (77, 6.5)])),
     ({"line_name": "Pakistan - India", "line_type": "Median line", "doc_date": "2012-03-09Z"}, LineString([(68.2, 23.6), (67.5, 22.8), (66.4, 22.0)])),
     ({"line_name": "Connection line Sri Lanka - India", "line_type": "Connection line", "doc_date": "2011-05-17Z"}, LineString([(79.3, 10.3), (79.3, 10.35)])),
     ({"line_name": "India Straight Baseline", "line_type": "Straight baseline", "doc_date": "2009-05-11Z"}, LineString([(72.6, 21.0), (72.7, 22.2)])),
     ({"line_name": "India Normal Baseline", "line_type": "Normal baseline (official)", "doc_date": "2009-05-11Z"}, LineString([(75, 12), (75.5, 11)]))]
fc(L, f"{raw}/mr_eez_boundaries.geojson")
print("ok")
