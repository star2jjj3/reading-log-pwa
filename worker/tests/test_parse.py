"""알라딘 검색/상세 파싱 로컬 검증 — worker.js의 parseSearchHtml/parseDetailHtml을 quickjs로 직접 실행한다."""
import gzip
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

import quickjs

HERE = os.path.dirname(os.path.abspath(__file__))
WORKER_DIR = os.path.dirname(HERE)
CACHE_DIR = os.path.join(HERE, "_cache")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")


def fetch(url, cache_name):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, cache_name)
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return open(path, encoding="utf-8").read()
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept-Language": "ko-KR,ko;q=0.9",
        "Accept": "text/html,application/xhtml+xml",
    })
    data = urllib.request.urlopen(req, timeout=20).read()
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    html = data.decode("utf-8", "replace")
    open(path, "w", encoding="utf-8").write(html)
    time.sleep(0.4)
    return html


def load_js():
    src = open(os.path.join(WORKER_DIR, "worker.js"), encoding="utf-8").read()
    src = src.replace("export default {", "const __defaultHandler = {")
    src = src.replace("export function ", "function ")
    src += "\nglobalThis.parseSearchHtml = parseSearchHtml;\nglobalThis.parseDetailHtml = parseDetailHtml;\n"
    ctx = quickjs.Context()
    ctx.eval(src)
    return ctx


def main():
    ctx = load_js()
    queries = ["돈의 심리학", "사피엔스", "돈의 속성"]
    report = {"queries": {}}
    ok = True
    for q in queries:
        url = ("https://www.aladin.co.kr/search/wsearchresult.aspx?SearchTarget=Book&SearchWord="
               + urllib.parse.quote(q))
        html = fetch(url, "search-" + q.replace(" ", "_") + ".html")
        raw = ctx.eval("JSON.stringify(parseSearchHtml(%s))" % json.dumps(html))
        results = json.loads(raw)
        print("\n=== 검색:", q, "→", len(results), "건")
        for i, r in enumerate(results[:5]):
            print("  %d. [%s] %s | %s | %s | %s | %s" % (
                i + 1, r["itemId"], r["title"], r.get("subtitle", "")[:30],
                r["author"], r["publisher"], r["year"]))
            print("      cover:", r["cover"])
        details = []
        for r in results[:3]:
            durl = "https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=" + r["itemId"]
            dhtml = fetch(durl, "detail-" + r["itemId"] + ".html")
            d = json.loads(ctx.eval("JSON.stringify(parseDetailHtml(%s, %s))" % (json.dumps(dhtml), json.dumps(r["itemId"]))))
            d.pop("link", None)
            details.append(d)
            print("      상세[%s] %s | %s | %s | %s쪽 | ISBN %s" % (
                d["itemId"], d["title"], d["author"], d["publisher"], d["totalPages"], d["isbn"]))
            print("          cover:", d["cover"])
        report["queries"][q] = {"search": results, "details": details}
        # checks
        if len(results) < 3:
            print("  !! 결과 3건 미만"); ok = False
        for r in results:
            if not r["cover"].startswith("https://image.aladin.co.kr/"):
                print("  !! 표지 URL 이상:", r); ok = False
            if not r["author"] or not r["publisher"] or not r["year"]:
                print("  !! 필드 누락:", r); ok = False
            if "(" in r["publisher"] and "주" in r["publisher"]:
                print("  !! 출판사 정리 불완전:", r["publisher"]); ok = False
        if q == "돈의 심리학":
            d0 = details[0]
            if "돈의 심리학" not in d0["title"] or d0["totalPages"] != 416 or d0["author"] != "모건 하우절" \
                    or d0["publisher"] != "인플루엔셜" or d0["isbn"] != "9791168343443":
                print("  !! 돈의 심리학 상세 기대값 불일치:", d0); ok = False
            if ("모건 하우절" not in results[0]["author"]) or results[0]["publisher"] != "인플루엔셜" \
                    or results[0]["year"] != "2021":
                print("  !! 돈의 심리학 검색 기대값 불일치:", results[0]); ok = False
        if q == "사피엔스":
            d0 = details[0]
            if "사피엔스" not in d0["title"] or d0["totalPages"] <= 0 or d0["author"] != "유발 하라리" \
                    or d0["publisher"] != "김영사":
                print("  !! 사피엔스 상세 기대값 불일치:", d0); ok = False
        if q == "돈의 속성":
            d0 = details[0]
            if "돈의 속성" not in d0["title"] or d0["totalPages"] <= 0 or d0["author"] != "김승호" \
                    or d0["publisher"] != "스노우폭스북스":
                print("  !! 돈의 속성 상세 기대값 불일치:", d0); ok = False

    out = os.path.join(HERE, "parse-report.json")
    json.dump(report, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("\nRESULT:", "PASS" if ok else "FAIL", "→", out)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
