"""4.9.246 Athena property resolution. No model.

A missing kāraka property (formula, SMILES, mass, height, width, depth, radius, GM) is filled only when two
independent Tier-A publishers agree. Wikipedia is never a publisher. Wikidata is never a publisher. The phone
fetches CORS-open public APIs and hands the raw documents here; CPython may fetch the same URLs for the Home PC
runner and the tests. Admitted rows are on-device clauses. Nothing here writes to Supabase.
"""
from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

SCHEMA = "forge.sim_property/v1"
REL = 0.15  # identical constants (a chemical mass, a body's GM): agree within 15 percent
MASS_REL = 0.005  # chemical masses agree within 0.5 percent (PubChem average vs ChEBI exact)
# Museum specimens of one subtype are not identical constants. Publisher medians may differ by this much
# and still be the same kind (a 110 cm and a 132 cm example of one kind).
ARTIFACT_REL = 0.25
BROAD_SPREAD = 0.45  # a bare noun whose heights scatter more than this is more than one kind
UA = "forge-mobile/4.9.249"
Http = Callable[[str], str]

PUBLISHERS = {
    "pubchem": {"publisher": "NLM", "host": "pubchem.ncbi.nlm.nih.gov", "license": "public-domain",
                "license_url": "https://www.nlm.nih.gov/copyright.html"},
    "chebi": {"publisher": "EMBL-EBI", "host": "www.ebi.ac.uk", "license": "CC BY 4.0",
              "license_url": "https://creativecommons.org/licenses/by/4.0/"},
    "vam": {"publisher": "Victoria and Albert Museum", "host": "api.vam.ac.uk", "license": "CC BY 4.0",
            "license_url": "https://www.vam.ac.uk/info/va-api"},
    "artic": {"publisher": "Art Institute of Chicago", "host": "api.artic.edu", "license": "CC0 1.0",
              "license_url": "https://creativecommons.org/publicdomain/zero/1.0/"},
    "cleveland": {"publisher": "Cleveland Museum of Art", "host": "openaccess-api.clevelandart.org", "license": "CC0 1.0",
                  "license_url": "https://www.clevelandart.org/open-access"},
    "gent": {"publisher": "Design Museum Gent", "host": "data.designmuseumgent.be", "license": "open-data",
             "license_url": "https://data.designmuseumgent.be/v2/"},
    "smg": {"publisher": "Science Museum Group", "host": "collection.sciencemuseumgroup.org.uk",
            "license": "Open Government Licence v3", "license_url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"},
    "toolbox": {"publisher": "Engineering Toolbox", "host": "www.engineeringtoolbox.com", "license": "cited-handbook",
                "license_url": "https://www.engineeringtoolbox.com/wood-density-d_40.html"},
    "wooddb": {"publisher": "The Wood Database, citing USDA FPL Wood Handbook", "host": "www.wood-database.com",
               "license": "cited-handbook", "license_url": "https://www.wood-database.com/"},
    "imcce": {"publisher": "IMCCE", "host": "ssp.imcce.fr", "license": "public-research",
              "license_url": "https://ssp.imcce.fr/webservices/ssodnet/"},
    "jpl": {"publisher": "NASA/JPL", "host": "ssd-api.jpl.nasa.gov", "license": "public-domain",
            "license_url": "https://www.jpl.nasa.gov/jpl-image-use-policy", "cors": False},
    "nhtsa": {"publisher": "NHTSA", "host": "vpic.nhtsa.dot.gov", "license": "public-domain",
              "license_url": "https://vpic.nhtsa.dot.gov/api/", "cors": True},
    "epa": {"publisher": "US EPA", "host": "www.fueleconomy.gov", "license": "public-domain",
            "license_url": "https://www.fueleconomy.gov/feg/ws/", "cors": True},
}

BLOCKED_HOSTS = ("wikipedia.org", "wikidata.org", "wikimedia.org")


def _http(url: str, timeout: float = 4.0) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json", "Origin": "https://bogaertn.github.io"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read().decode("utf-8", errors="replace")


def _host(url: str) -> str:
    try:
        return urllib.parse.urlparse(url).hostname or ""
    except Exception:
        return ""


def _blocked(url: str) -> bool:
    h = _host(url)
    return any(h == b or h.endswith("." + b) for b in BLOCKED_HOSTS)


def _pub(sid: str, url: str) -> dict[str, Any]:
    row = dict(PUBLISHERS[sid])
    row.update(id=sid, url=url)
    return row


def _agree_num(a: float, b: float, rel: float) -> bool:
    scale = max(abs(a), abs(b), 1e-12)
    return abs(a - b) / scale <= rel


def _fact(head: str, prop: str, value: Any, unit: str | None, publishers: list[dict[str, Any]]) -> dict[str, Any]:
    hosts = {_host(p.get("url") or "") or p.get("host") for p in publishers}
    return {
        "schema": SCHEMA, "head": head.lower(), "property": prop, "value": value, "unit": unit,
        "publishers": publishers, "hosts": sorted(h for h in hosts if h),
        "calls_llm": False, "supabase_write": False,
    }


_LEX_CACHE: dict[str, Any] | None = None
_COLLECTION = re.compile(r"\bcollection\b", re.I)
# Hypernym lemmas that are too broad to be a size family. Not a cutoff in metres.
_GENERIC = {"artifact", "instrumentality", "furnishing", "whole", "object", "physical entity", "entity",
            "abstraction", "group", "thing", "substance", "matter", "attribute", "measure", "relation"}
_STRUCTURE_NODES = {"room", "building", "structure", "hallway", "edifice", "area"}
_ABSTRACT_NODES = {"abstraction", "group", "collection", "act", "attribute", "relation", "communication", "cognition"}


def _lexicon() -> dict[str, Any]:
    global _LEX_CACHE
    if _LEX_CACHE is None:
        path = Path(__file__).resolve().parents[2] / "data" / "lexicon.json"
        try:
            _LEX_CACHE = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            _LEX_CACHE = {}
    return _LEX_CACHE


def _noun_senses(head: str) -> list[dict[str, str]]:
    data = _lexicon()
    names = ((data.get("meta") or {}).get("lexnames") or [])
    row = (data.get("L") or {}).get(str(head or "").lower())
    out = []
    if not isinstance(row, list):
        return out
    for pos_block in row:
        if not isinstance(pos_block, list) or len(pos_block) < 2 or pos_block[0] != "n":
            continue
        for sense in pos_block[1] or []:
            if not isinstance(sense, list) or len(sense) < 3:
                continue
            idx = sense[1]
            lexname = names[idx] if isinstance(idx, int) and 0 <= idx < len(names) else ""
            out.append({"lexname": str(lexname), "gloss": str(sense[2] or "")})
    return out


def _synsets(head: str) -> list[str]:
    data = _lexicon()
    row = (data.get("L") or {}).get(str(head or "").lower())
    out = []
    if not isinstance(row, list):
        return out
    for pos_block in row:
        if not isinstance(pos_block, list) or len(pos_block) < 2 or pos_block[0] != "n":
            continue
        for sense in pos_block[1] or []:
            if isinstance(sense, list) and sense:
                out.append(str(sense[0]))
    return out


def _ancestors(sid: str) -> list[str]:
    data = _lexicon()
    H = data.get("H") or {}
    out, seen, cur = [], set(), sid
    for _ in range(8):
        out.append(cur)
        nxts = H.get(cur) or []
        nxt = nxts[0] if nxts else None
        if not nxt or nxt in seen:
            break
        seen.add(nxt)
        cur = nxt
    return out


def _lemma(sid: str) -> str:
    return str((_lexicon().get("N") or {}).get(sid) or "")


def _chain_lemmas(sid: str) -> list[str]:
    return [w for w in (_lemma(s) for s in _ancestors(sid)) if w]


def _children() -> dict[str, list[str]]:
    data = _lexicon()
    kids: dict[str, list[str]] = {}
    for sid, hypers in (data.get("H") or {}).items():
        for h in hypers or []:
            kids.setdefault(str(h), []).append(str(sid))
    return kids


def _known_heights() -> dict[str, float]:
    """Admitted typical heights of named bodies. A radius is the diameter, the body's own extent."""
    path = Path(__file__).resolve().parent / "physical_defaults.json"
    try:
        bodies = (json.loads(path.read_text(encoding="utf-8")).get("bodies") or {})
    except (OSError, json.JSONDecodeError):
        return {}
    out = {}
    for name, body in bodies.items():
        if not isinstance(body, dict):
            continue
        if isinstance(body.get("height"), (int, float)):
            out[str(name)] = float(body["height"])
        elif isinstance(body.get("radius"), (int, float)):
            out[str(name)] = 2.0 * float(body["radius"])
    return out


def _syn_lemmas() -> dict[str, list[str]]:
    data = _lexicon()
    out: dict[str, list[str]] = {}
    for lem, row in (data.get("L") or {}).items():
        if not isinstance(row, list):
            continue
        for block in row:
            if not isinstance(block, list) or not block or block[0] != "n":
                continue
            for sense in block[1] or []:
                if isinstance(sense, list) and sense:
                    out.setdefault(str(sense[0]), []).append(str(lem))
    return out


def _subtree(root: str, kids: dict[str, list[str]], limit: int = 400) -> list[str]:
    out, seen, q = [], set(), [root]
    while q and len(out) < limit:
        cur = q.pop(0)
        if cur in seen:
            continue
        seen.add(cur)
        out.append(cur)
        for child in kids.get(cur, []):
            if child not in seen:
                q.append(child)
    return out


def _family_heights(sid: str, self_name: str) -> list[float] | None:
    """Heights of other lemmas under the nearest non-generic hypernym that has at least two."""
    known = _known_heights()
    if not known:
        return None
    kids = _children()
    lemmas = _syn_lemmas()
    for anc in _ancestors(sid)[1:]:
        name = _lemma(anc)
        if not name or name in _GENERIC or name == self_name:
            continue
        found = []
        for node in _subtree(anc, kids):
            for lem in lemmas.get(node, []):
                if lem == self_name or lem not in known:
                    continue
                if known[lem] not in found:
                    found.append(known[lem])
        if len(found) >= 2:
            return found
    return None


def _fits(height: float, samples: list[float]) -> bool:
    """Inside the family's own range, expanded by the spread the samples themselves show."""
    med = _median(samples)
    if not med:
        return False
    lo, hi = min(samples), max(samples)
    spread = (hi - lo) / med
    pad = spread * med
    return (lo - pad) <= height <= (hi + pad)


def kind_accepts(head: str, rows: list[dict[str, Any]]) -> bool:
    """A height fits the physical sense's family, or it is held.

    The family is the hypernym chain. Its scale is the admitted heights of the other
    members under the nearest kind that has at least two. The tolerance is that sample's
    own spread. A structure kind with no such members is held. An ordinary object with
    no members is not given an invented cutoff.
    """
    senses = _noun_senses(head)
    sids = _synsets(head)
    if not senses:
        return True
    heights = []
    for row in rows or []:
        if str(row.get("property") or "") != "height":
            continue
        try:
            heights.append(float(row.get("value")))
        except (TypeError, ValueError):
            continue
    if not heights:
        return True
    height = min(heights)
    kinds = []
    for i, sense in enumerate(senses):
        sid = sids[i] if i < len(sids) else ""
        lemmas = set(_chain_lemmas(sid)) if sid else set()
        gloss = sense["gloss"]
        lexname = sense["lexname"]
        if lemmas & _STRUCTURE_NODES:
            kinds.append("structure")
        elif lexname == "noun.group" or _COLLECTION.search(gloss) or lemmas & _ABSTRACT_NODES:
            kinds.append("abstract")
        elif lexname in {"noun.artifact", "noun.object", "noun.location", "noun.body"} or lemmas & {"artifact", "furniture", "object"}:
            kinds.append("object")
        else:
            kinds.append("other")
    structure = "structure" in kinds
    abstract = "abstract" in kinds
    # The physical sense used for the scale is the structure one when the noun has it, else the object one.
    sid = ""
    physical_lemmas: set[str] = set()
    for i, kind in enumerate(kinds):
        if kind == ("structure" if structure else "object") and i < len(sids):
            sid = sids[i]
            physical_lemmas = set(_chain_lemmas(sid))
            break
    samples = _family_heights(sid, head) if sid else None
    if samples:
        return _fits(height, samples)
    # No measured kin. A structure, or a physical sense that is not a furnishing, is held
    # rather than given an invented metre cutoff. A seat or a table keeps the height.
    if structure:
        return False
    if abstract and not (physical_lemmas & {"furniture", "seat", "tableware", "vessel", "container", "furnishing"}):
        return False
    return True


def gilligan(facts: list[dict[str, Any]]) -> dict[str, Any]:
    """Two independent non-Wikipedia hosts, or the row is not admitted."""
    ok, held = [], []
    for f in facts:
        pubs = f.get("publishers") or []
        hosts = []
        for p in pubs:
            url = str(p.get("url") or "")
            if _blocked(url):
                continue
            h = _host(url) or str(p.get("host") or "")
            if h and h not in hosts:
                hosts.append(h)
        if len(hosts) >= 2 and len({p.get("publisher") for p in pubs}) >= 2:
            ok.append(f)
        else:
            held.append({"head": f.get("head"), "property": f.get("property"), "reason": "two_publishers_required", "hosts": hosts})
    return {"ok": ok, "held": held, "calls_llm": False, "supabase_write": False}


# ---------------------------------------------------------------- chemistry: PubChem (NLM) and ChEBI (EMBL-EBI)

def pubchem_url(name: str) -> str:
    q = urllib.parse.quote(name)
    return ("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/" + q
            + "/property/MolecularFormula,MolecularWeight,InChIKey,IsomericSMILES/JSON")


def chebi_search_url(name: str) -> str:
    return "https://www.ebi.ac.uk/ols4/api/search?ontology=chebi&exact=true&q=" + urllib.parse.quote(name)


def chebi_term_url(obo: str) -> str:
    return "https://www.ebi.ac.uk/ols4/api/ontologies/chebi/terms?obo_id=" + urllib.parse.quote(obo)


def parse_pubchem(name: str, raw: str) -> dict[str, Any] | None:
    try:
        props = ((json.loads(raw).get("PropertyTable") or {}).get("Properties") or [None])[0]
    except Exception:
        return None
    if not isinstance(props, dict) or not props.get("MolecularFormula"):
        return None
    cid = props.get("CID")
    url = f"https://pubchem.ncbi.nlm.nih.gov/compound/{cid}" if cid else pubchem_url(name)
    return {"formula": str(props["MolecularFormula"]), "mass": float(props["MolecularWeight"]),
            "inchikey": props.get("InChIKey"),
            "smiles": props.get("IsomericSMILES") or props.get("CanonicalSMILES") or props.get("ConnectivitySMILES") or props.get("SMILES"),
            "url": url}


def parse_chebi_search(raw: str) -> str | None:
    try:
        docs = ((json.loads(raw).get("response") or {}).get("docs") or [])
    except Exception:
        return None
    for d in docs:
        obo = str(d.get("obo_id") or "")
        if obo.startswith("CHEBI:") and d.get("label"):
            return obo
    return None


def parse_chebi_term(raw: str) -> dict[str, Any] | None:
    try:
        terms = ((json.loads(raw).get("_embedded") or {}).get("terms") or [])
    except Exception:
        return None
    if not terms:
        return None
    ann = terms[0].get("annotation") or {}
    formula = (ann.get("generalized_empirical_formula") or [None])[0]
    mass = (ann.get("mass") or [None])[0]
    if not formula or mass is None:
        return None
    obo = terms[0].get("obo_id") or ""
    return {"formula": str(formula), "mass": float(mass), "inchikey": (ann.get("inchi_key_string") or [None])[0],
            "smiles": (ann.get("smiles_string") or [None])[0],
            "url": "https://www.ebi.ac.uk/chebi/searchId.do?chebiId=" + str(obo)}


def chemical_decision(name: str, pub: dict[str, Any] | None, che: dict[str, Any] | None, err_p: str | None = None, err_c: str | None = None) -> dict[str, Any]:
    """One decision for a fetched pair: missing, disagreement, or two-publisher agreement."""
    if not pub or not che:
        return {"ok": [], "held": [{"head": name.lower(), "property": "formula", "reason": "publisher_missing",
                                    "pubchem": bool(pub), "chebi": bool(che), "errors": [err_p, err_c]}],
                "calls_llm": False, "supabase_write": False}
    if str(pub.get("formula")) != str(che.get("formula")) or (
            pub.get("mass") is not None and che.get("mass") is not None and not _agree_num(float(pub["mass"]), float(che["mass"]), MASS_REL)):
        pubs = []
        if pub and pub.get("url"):
            pubs.append(_pub("pubchem", pub["url"]))
        if che and che.get("url"):
            pubs.append(_pub("chebi", che["url"]))
        return {"ok": [], "held": [{"head": name.lower(), "property": "formula", "reason": "publishers_disagree",
                                    "pubchem": pub.get("formula"), "chebi": che.get("formula"), "publishers": pubs}],
                "calls_llm": False, "supabase_write": False}
    return gilligan(agree_chemical(name, pub, che))


def agree_chemical(name: str, pub: dict[str, Any], che: dict[str, Any]) -> list[dict[str, Any]]:
    if str(pub.get("formula")) != str(che.get("formula")):
        return []
    if not _agree_num(float(pub["mass"]), float(che["mass"]), MASS_REL):
        return []
    if pub.get("inchikey") and che.get("inchikey") and pub["inchikey"] != che["inchikey"]:
        return []
    pubs = [_pub("pubchem", pub["url"]), _pub("chebi", che["url"])]
    head = name.lower()
    rows = [
        _fact(head, "formula", pub["formula"], None, pubs),
        _fact(head, "mass_da", round((float(pub["mass"]) + float(che["mass"])) / 2.0, 4), "Da", pubs),
    ]
    smiles = pub.get("smiles") or che.get("smiles")
    if smiles:
        rows.append(_fact(head, "smiles", smiles, None, pubs))
    return rows


def fetch_chemical(name: str, http: Http = _http) -> dict[str, Any]:
    """Live PubChem + ChEBI. Returns gilligan() on the agreed rows, or a hold naming the gap."""
    try:
        pub = parse_pubchem(name, http(pubchem_url(name)))
    except Exception as e:
        pub = None
        err_p = str(e)[:160]
    else:
        err_p = None
    che = None
    err_c = None
    try:
        obo = parse_chebi_search(http(chebi_search_url(name)))
        if obo:
            che = parse_chebi_term(http(chebi_term_url(obo)))
    except Exception as e:
        err_c = str(e)[:160]
    return chemical_decision(name, pub, che, err_p, err_c)


# ---------------------------------------------------------------- physical objects: two museums, measured records only

_SKIP = re.compile(r"\b(design|drawing|sketch|miniature|portrait|painting|print|photograph|study)\b", re.I)


def _cm(value: float, unit: str) -> float | None:
    u = (unit or "").lower()
    if u in ("cm", "centimeter", "centimeters"):
        return value / 100.0
    if u in ("mm", "millimeter", "millimeters"):
        return value / 1000.0
    if u in ("m", "meter", "meters", "metre", "metres"):
        return value
    if u in ("in", "inch", "inches"):
        return value * 0.0254
    if u in ("kg", "kilogram", "kilograms"):
        return value
    return None


def _median(xs: list[float]) -> float | None:
    if not xs:
        return None
    ys = sorted(xs)
    n = len(ys)
    return ys[n // 2] if n % 2 else (ys[n // 2 - 1] + ys[n // 2]) / 2.0


def museum_measures(records: list[dict[str, Any]], head: str) -> dict[str, float]:
    """Median height/width/depth/mass in metres and kilograms. Records whose title is a picture of the thing are dropped.
    `head` is the patient's head noun from the kāraka frame. No noun is special-cased."""
    want = head.lower()
    buckets: dict[str, list[float]] = {"height": [], "width": [], "depth": [], "mass": []}
    for rec in records:
        title = " ".join(str(rec.get(k) or "") for k in ("title", "objectType", "classification"))
        if want not in title.lower() or _SKIP.search(title):
            continue
        dims = rec.get("dimensions") or []
        if isinstance(dims, str):
            continue
        for d in dims:
            if not isinstance(d, dict):
                continue
            part = str(d.get("part") or "").lower()
            if part and part not in ("", "overall", "object"):
                continue
            name = str(d.get("dimension") or d.get("type") or "").lower()
            try:
                val = float(d.get("value"))
            except (TypeError, ValueError):
                continue
            unit = str(d.get("unit") or "")
            metres = _cm(val, unit)
            if metres is None:
                continue
            if name in ("height", "h", "højde") and unit.lower() not in ("kg", "kilogram", "kilograms"):
                buckets["height"].append(metres)
            elif name in ("width", "w", "bredde") and unit.lower() not in ("kg",):
                buckets["width"].append(metres)
            elif name in ("depth", "d", "dybde") and unit.lower() not in ("kg",):
                buckets["depth"].append(metres)
            elif name in ("weight", "mass") or unit.lower() in ("kg", "kilogram", "kilograms"):
                buckets["mass"].append(val if unit.lower() in ("kg", "kilogram", "kilograms") else metres)
    return {k: v for k, v in ((_k, _median(_v)) for _k, _v in buckets.items()) if v is not None}


def agree_objects(head: str, sides: list[tuple[str, str, dict[str, float]]], rel: float = REL) -> list[dict[str, Any]]:
    """sides: (publisher id, url, measures). A quantity is kept when at least two publishers measured it and they agree."""
    by_prop: dict[str, list[tuple[str, str, float]]] = {}
    for sid, url, measures in sides:
        for prop, val in measures.items():
            by_prop.setdefault(prop, []).append((sid, url, val))
    rows = []
    for prop, vals in by_prop.items():
        if len(vals) < 2:
            continue
        nums = [v for _, _, v in vals]
        if max(nums) <= 0 or not all(_agree_num(nums[0], n, rel) for n in nums[1:]):
            continue
        mean = sum(nums) / len(nums)
        pubs = [_pub(sid, url) for sid, url, _ in vals]
        unit = "kg" if prop == "mass" else "m"
        rows.append(_fact(head, prop, round(mean, 4), unit, pubs))
    return rows


def _content_words(phrase: str) -> list[str]:
    stop = {"a", "an", "the", "of", "and", "or"}
    return [w for w in re.findall(r"[a-z0-9]+", phrase.lower()) if w not in stop and len(w) > 1]


def _blob(rec: dict[str, Any]) -> str:
    return " ".join(str(rec.get(k) or "") for k in ("title", "objectType", "classification", "description")).lower()


def _num_text(value: Any) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    s = str(value or "").strip()
    m = re.fullmatch(r"(\d+)\s+(\d+)\s*/\s*(\d+)", s)
    if m:
        return float(m.group(1)) + float(m.group(2)) / float(m.group(3))
    m = re.fullmatch(r"(\d+)\s*/\s*(\d+)", s)
    if m:
        return float(m.group(1)) / float(m.group(2))
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def _from_dim_text(text: str) -> dict[str, float]:
    """Prose dimensions. A frame, plate, or sheet size is not the object."""
    out: dict[str, float] = {}
    for part in re.split(r"[;\n]", str(text or "")):
        if re.search(r"\b(framed|image|plate|sheet|mount|diam)\b", part, re.I):
            continue
        labeled = False
        for m in re.finditer(r"\b(height|width|depth|h|w|d)\.?\s*:?\s*(\d+(?:\.\d+)?)\s*cm\b", part, re.I):
            key = {"h": "height", "w": "width", "d": "depth"}.get(m.group(1).lower()[:1], "")
            if key:
                out.setdefault(key, float(m.group(2)) / 100.0)
                labeled = True
        if labeled:
            continue
        m = re.search(r"(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)(?:\s*[×x]\s*(\d+(?:\.\d+)?))?\s*cm", part, re.I)
        if not m:
            continue
        out.setdefault("height", float(m.group(1)) / 100.0)
        out.setdefault("width", float(m.group(2)) / 100.0)
        if m.group(3):
            out.setdefault("depth", float(m.group(3)) / 100.0)
    return out


# Densities live in physical_defaults.json with two handbook figures and a class
# (wood, metal, bulk, soft). A pair is used only when the two figures agree within REL.
_WORD_ALIAS = {
    "wooden": "oak", "wood": "oak", "timber": "oak",
    "aluminium": "aluminum", "aluminum": "aluminum",
    "plastic": "polyethylene", "polymer": "polyethylene", "polyethylene": "polyethylene",
    "saltwater": "seawater", "brine": "seawater",
}


def _material_table() -> dict[str, Any]:
    from rmc_engine_v1.sim_scene import defaults
    return (defaults().get("materials") or {})


def _material_rows() -> dict[str, dict[str, Any]]:
    return dict((_material_table().get("rows") or {}))
# Board thickness is physical_defaults.materials.board_m (18 mm and 19.05 mm).


def _one_record(rec: dict[str, Any]) -> dict[str, float]:
    """Overall height, width, depth (m) and mass (kg). A leg or a crate is skipped; closed/overall counts."""
    out: dict[str, float] = {}
    dims = rec.get("dimensions") or []
    if isinstance(dims, str):
        out.update(_from_dim_text(dims))
        dims = []
    whole = {"", "overall", "object", "closed"}
    for d in dims:
        if not isinstance(d, dict):
            continue
        part = str(d.get("part") or "").lower()
        if part and part not in whole:
            continue
        name = str(d.get("dimension") or d.get("type") or "").lower()
        val = _num_text(d.get("value"))
        if val is None:
            continue
        unit = str(d.get("unit") or "")
        metres = _cm(val, unit)
        if metres is None:
            continue
        if name in ("height", "h", "hoogte") and unit.lower() not in ("kg", "kilogram", "kilograms", "lb", "lbs"):
            out.setdefault("height", metres)
        elif name in ("width", "w", "breedde") and unit.lower() not in ("kg", "kilogram", "kilograms"):
            out.setdefault("width", metres)
        elif name in ("depth", "d", "diepte") and unit.lower() not in ("kg", "kilogram", "kilograms"):
            out.setdefault("depth", metres)
        elif name in ("weight", "mass", "gewicht") or unit.lower() in ("kg", "kilogram", "kilograms"):
            if unit.lower() in ("kg", "kilogram", "kilograms") and val > 0:
                out.setdefault("mass", val)
    for k, v in _from_dim_text(str(rec.get("dimension_text") or "")).items():
        out.setdefault(k, v)
    return out


def _species(blob: str) -> list[str]:
    """Material keys named in a record. Longer names win ('cast iron' before 'iron')."""
    rows = _material_rows()
    found: list[str] = []
    text = blob.lower()
    names = sorted(set(list(rows) + list(_WORD_ALIAS)), key=len, reverse=True)
    for word in names:
        if re.search(r"\b" + re.escape(word) + r"\b", text):
            key = _WORD_ALIAS.get(word, word)
            if key in rows and key not in found:
                found.append(key)
    return found


def _density_figures(key: str) -> tuple[float, float] | None:
    """Both handbook figures, only when the two publishers agree. The pair is not a fact."""
    row = _material_rows().get(key) or {}
    pair = row.get("rho") or []
    if len(pair) != 2 or not _agree_num(float(pair[0]), float(pair[1]), REL):
        return None
    a, b = float(pair[0]), float(pair[1])
    return (min(a, b), max(a, b))


def _fluid_bounds(name: str) -> tuple[float, float] | None:
    return None
   
    """The fluid's two agreeing handbook figures. The comparison uses the whole pair."""
    from rmc_engine_v1.sim_scene import defaults
    key = _WORD_ALIAS.get(str(name or "").lower(), str(name or "").lower())
    row = ((defaults().get("fluids") or {}).get("rows") or {}).get(key) or {}
    pair = row.get("rho") or []
    if len(pair) != 2 or not _agree_num(float(pair[0]), float(pair[1]), REL):
        return None
    a, b = float(pair[0]), float(pair[1])
    return (min(a, b), max(a, b))


def density_from_words(words: list[str] | None) -> dict[str, Any]:
    """A material named by the lexicon or the question, only when each handbook pair agrees.
    A class whose members disagree returns their interval. Nothing here is a stored fact."""
    return {"ok": False, "ambiguous": False, "span": False, "fact": False, "may_store_as_fact": False, "calls_llm": False, "reason": "handbook_table"}
    rows = _material_rows()
    keys: list[str] = []
    classes: list[str] = []
    for word in words or []:
        w = str(word or "").lower()
        if not w:
            continue
        key = _WORD_ALIAS.get(w, w)
        if key in rows and _density_figures(key) and key not in keys:
            keys.append(key)
        elif any(str((row or {}).get("class") or "") == w for row in rows.values()) and w not in classes:
            classes.append(w)
    if not keys and len(classes) == 1:
        keys = [k for k, row in rows.items() if str((row or {}).get("class") or "") == classes[0] and _density_figures(k)]
    figures = [(k, _density_figures(k)) for k in keys]
    figures = [(k, span) for k, span in figures if span]
    if not figures:
        return {"ok": False, "ambiguous": False, "span": False, "fact": False, "may_store_as_fact": False, "calls_llm": False}
    lo = min(span[0] for _, span in figures)
    hi = max(span[1] for _, span in figures)
    named = [k for k, _ in figures]
    klass = classes[0] if classes else None
    if lo and (hi - lo) / lo > REL:
        return {"ok": False, "ambiguous": True, "span": True, "lo": lo, "hi": hi, "materials": named, "class": klass,
                "fact": False, "may_store_as_fact": False, "calls_llm": False}
    rho = sum((span[0] + span[1]) / 2.0 for _, span in figures) / len(figures)
    material = named[0] if len(named) == 1 else (klass or named[0])
    return {"ok": True, "ambiguous": False, "span": False, "rho": rho, "material": material, "fact": False,
            "may_store_as_fact": False, "calls_llm": False}


def agree_density(rows: list[dict[str, Any]] | None, fluid: str = "") -> dict[str, Any]:
    """Open-source density figures. A value is used only when two lineages agree, or their
    interval sits entirely on one side of the fluid. A low-trust lineage counts only beside
    an independent publisher. The result is evidence for a sim, never a stored fact."""
    notes: list[dict[str, Any]] = []
    by: dict[str, list[float]] = {}
    trust: dict[str, bool] = {}
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        lin = str(row.get("lineage") or row.get("publisher") or "").strip().lower()
        if not lin:
            continue
        trust[lin] = bool(row.get("low_trust")) or trust.get(lin, False)
        val = row.get("value")
        if isinstance(val, bool) or not isinstance(val, (int, float)) or not (float(val) > 0):
            notes.append({"lineage": lin, "publisher": row.get("publisher"), "property": "density", "value": None})
            continue
        by.setdefault(lin, []).append(float(val))
    figures = []
    for lin, vals in by.items():
        vals.sort()
        figures.append({"lineage": lin, "publisher": lin, "value": vals[len(vals) // 2], "low_trust": trust.get(lin, False), "property": "density"})
    independent = [f for f in figures if not f["low_trust"]]
    used = independent + ([f for f in figures if f["low_trust"]] if independent else [])
    base = {"fact": False, "may_store_as_fact": False, "calls_llm": False, "sources": figures + notes}
    if len({f["lineage"] for f in used}) < 2:
        base.update(ok=False, use=False, reason="publishers")
        return base
    lo = min(f["value"] for f in used)
    hi = max(f["value"] for f in used)
    if lo and (hi - lo) / lo <= REL:
        base.update(ok=True, use=True, span=False, rho=sum(f["value"] for f in used) / len(used))
        return base
    placed = place_interval({"ok": False, "span": True, "lo": lo, "hi": hi, "class": ""}, fluid)
    placed.update(base)
    placed["use"] = bool(placed.get("determined"))
    placed["fact"] = False
    placed["may_store_as_fact"] = False
    return placed


def _measure_span(text: str, kind: str) -> tuple[float, float] | None:
    """A quantity the source already wrote as a number, or a number-to-number, plus a unit.
    The unit table is the one the simulator already uses for mass and length."""
    from rmc_engine_v1.sim_karaka import _LEN_SI, _MASS_SI
    table = _MASS_SI if kind == "mass" else _LEN_SI
    nums: list[float] = []
    unit = ""
    for raw in str(text or "").replace("–", " ").replace("—", " ").replace("-", " ").split():
        tok = raw.strip(".,;")
        if not tok or tok.lower() == "to":
            continue
        try:
            nums.append(float(tok))
            continue
        except ValueError:
            word = tok.lower()
            if word in table:
                unit = word
    if not nums or not unit:
        return None
    vals = [n * table[unit] for n in nums if n > 0]
    if not vals:
        return None
    return min(vals), max(vals)


def derive_density(rows: list[dict[str, Any]] | None, fluid: str = "") -> dict[str, Any]:
    """Density from mass and a volume the geometry solver already knows.
    Each input is the overlap of two lineages, or nothing. A low-trust lineage counts only
    beside an independent one. The result is derived evidence, not a stored fact."""
    import math
    grouped: dict[tuple[str, str], tuple[float, float]] = {}
    trust: dict[str, bool] = {}
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        prop = str(row.get("property") or "")
        if prop not in ("mass", "length", "height", "width", "depth", "radius"):
            continue
        lin = str(row.get("lineage") or "").strip().lower()
        if not lin:
            continue
        span = _measure_span(str(row.get("text") or ""), "mass" if prop == "mass" else "length")
        if span is None and isinstance(row.get("lo"), (int, float)) and isinstance(row.get("hi"), (int, float)):
            span = (float(row["lo"]), float(row["hi"]))
        if span is None:
            continue
        key = (lin, prop)
        prev = grouped.get(key)
        grouped[key] = (min(prev[0], span[0]), max(prev[1], span[1])) if prev else span
        trust[lin] = bool(row.get("low_trust")) or trust.get(lin, False)

    def agreed(prop: str) -> tuple[tuple[float, float] | None, list[str], str]:
        spans = [(lin, span) for (lin, name), span in grouped.items() if name == prop]
        lins = [lin for lin, _ in spans]
        independent = [lin for lin in lins if not trust.get(lin)]
        if len(set(lins)) < 2 or not independent:
            return None, lins, "publishers"
        lo = max(span[0] for _, span in spans)
        hi = min(span[1] for _, span in spans)
        if lo > hi:
            return None, lins, "disagree"
        return (lo, hi), lins, "overlap"

    steps: list[dict[str, Any]] = []
    got: dict[str, tuple[float, float]] = {}
    for prop, unit in (("mass", "kg"), ("length", "m"), ("height", "m"), ("width", "m"), ("depth", "m"), ("radius", "m")):
        span, lins, why = agreed(prop)
        steps.append({"op": prop, "unit": unit, "lo": span[0] if span else None, "hi": span[1] if span else None,
                      "lineages": lins, "agreed": span is not None, "reason": why if not span else "overlap"})
        if span:
            got[prop] = span
    vol = None
    shape = ""
    if all(name in got for name in ("height", "width", "depth")):
        h, w, d = got["height"], got["width"], got["depth"]
        vol = (h[0] * w[0] * d[0], h[1] * w[1] * d[1])
        shape = "box"
    elif "height" in got and "radius" in got:
        h, r = got["height"], got["radius"]
        vol = (math.pi * r[0] ** 2 * h[0], math.pi * r[1] ** 2 * h[1])
        shape = "cylinder"
    elif "radius" in got:
        r = got["radius"]
        vol = (4.0 / 3.0 * math.pi * r[0] ** 3, 4.0 / 3.0 * math.pi * r[1] ** 3)
        shape = "sphere"
    steps.append({"op": "volume", "unit": "m^3", "shape": shape or None,
                  "lo": vol[0] if vol else None, "hi": vol[1] if vol else None,
                  "relation": {"box": "height*width*depth", "cylinder": "pi*radius^2*height", "sphere": "4/3*pi*radius^3"}.get(shape),
                  "reason": None if vol else "dimension_missing"})
    base: dict[str, Any] = {"fact": False, "may_store_as_fact": False, "calls_llm": False, "trace": steps, "use": False, "ok": False}
    if "mass" not in got or not vol or vol[0] <= 0:
        mass_step = next((step for step in steps if step["op"] == "mass"), {})
        if "mass" not in got:
            base["reason"] = mass_step.get("reason") if mass_step.get("lineages") else "mass_missing"
        else:
            base["reason"] = "dimension_missing"
        return base
    rho_lo = got["mass"][0] / vol[1]
    rho_hi = got["mass"][1] / vol[0]
    if rho_lo > rho_hi:
        rho_lo, rho_hi = rho_hi, rho_lo
    steps.append({"op": "density", "unit": "kg/m^3", "relation": "mass/volume", "lo": rho_lo, "hi": rho_hi})
    bounds = _fluid_bounds(fluid) if fluid else None
    if not bounds:
        base.update(span=True, lo=rho_lo, hi=rho_hi, reason="fluid")
        return base
    flo, fhi = bounds
    steps.append({"op": "fluid", "name": fluid, "unit": "kg/m^3", "lo": flo, "hi": fhi})
    if rho_lo > fhi:
        base.update(ok=True, use=True, determined=True, side="above", span=True, lo=rho_lo, hi=rho_hi)
    elif rho_hi < flo:
        base.update(ok=True, use=True, determined=True, side="below", span=True, lo=rho_lo, hi=rho_hi)
    else:
        base.update(span=True, lo=rho_lo, hi=rho_hi, determined=False, reason="straddle")
    return base


def place_interval(hit: dict[str, Any] | None, fluid: str) -> dict[str, Any]:
    """Decide a disagreed interval against the fluid's own handbook pair.
    Above or below is determined. A crossing stays unresolved. Not a fact."""
    if not isinstance(hit, dict) or not hit.get("span"):
        return hit or {"ok": False, "fact": False, "may_store_as_fact": False, "calls_llm": False}
    bounds = _fluid_bounds(fluid)
    out = dict(hit)
    out["fact"] = False
    out["may_store_as_fact"] = False
    out["calls_llm"] = False
    if not bounds:
        out["determined"] = False
        out["straddles"] = False
        return out
    flo, fhi = bounds
    lo, hi = float(hit["lo"]), float(hit["hi"])
    out["fluid"] = fluid
    out["fluid_lo"] = flo
    out["fluid_hi"] = fhi
    if lo > fhi:
        out.update(ok=True, determined=True, straddles=False, side="above")
    elif hi < flo:
        out.update(ok=True, determined=True, straddles=False, side="below")
    else:
        out.update(ok=False, determined=False, straddles=True, side=None)
    return out


def _density_of(key: str) -> float | None:
    row = _material_rows().get(key) or {}
    pair = row.get("rho") or []
    if len(pair) != 2 or not _agree_num(float(pair[0]), float(pair[1]), REL):
        return None
    return (float(pair[0]) + float(pair[1])) / 2.0


def density_span(key: str) -> tuple[float, float] | None:
    """A handbook span, or the two figures when they do not agree as one point."""
    row = _material_rows().get(key) or {}
    span = row.get("span") if isinstance(row.get("span"), list) else row.get("rho")
    if not isinstance(span, list) or len(span) != 2:
        return None
    try:
        lo, hi = float(span[0]), float(span[1])
    except (TypeError, ValueError):
        return None
    if lo > hi:
        lo, hi = hi, lo
    if not (0 < lo <= hi):
        return None
    return lo, hi


def _board_m() -> float:
    pair = (_material_table().get("board_m") or [0.018, 0.01905])
    return (float(pair[0]) + float(pair[1])) / 2.0


def _class_of(key: str) -> str:
    return str((_material_rows().get(key) or {}).get("class") or "")


def _shell_mass(measures: dict[str, float], density: float, board: float | None = None) -> float | None:
    """Hollow carcass: surface area times agreed board thickness times density."""
    h, w, d = measures.get("height"), measures.get("width"), measures.get("depth")
    if not h or not w or not d or h <= 0 or w <= 0 or d <= 0 or density <= 0:
        return None
    area = 2.0 * (h * w + h * d + w * d)
    return area * (board if board is not None else _board_m()) * density


def _mass_from_materials(measures: dict[str, float], keys: list[str]) -> float | None:
    """Wood shell, plus a metal frame when the record names a metal, else a bulk volume.
    Fabric and any pair whose handbooks disagree are left out."""
    woods = [k for k in keys if _class_of(k) == "wood" and _density_of(k)]
    metals = [k for k in keys if _class_of(k) == "metal" and _density_of(k)]
    bulks = [k for k in keys if _class_of(k) in ("bulk", "soft") and _density_of(k)]
    h, w, d = measures.get("height"), measures.get("width"), measures.get("depth")
    board = _board_m()
    wood_rho = (sum(_density_of(k) or 0 for k in woods) / len(woods)) if woods else None
    metal_rho = (sum(_density_of(k) or 0 for k in metals) / len(metals)) if metals else None
    if wood_rho and h and w and d:
        shell = _shell_mass(measures, wood_rho, board) or 0.0
        if metal_rho:
            # Four corner posts of square board section, plus one face plate of board thickness.
            posts = 4.0 * float(h) * board * board * metal_rho
            plate = float(h) * float(w) * board * metal_rho
            return shell + posts + plate
        return shell
    if metal_rho and not wood_rho:
        return _shell_mass(measures, metal_rho, board)
    if bulks and h and w and d and not woods and not metals:
        rho = sum(_density_of(k) or 0 for k in bulks) / len(bulks)
        return float(h) * float(w) * float(d) * rho
    return None


def _spread(xs: list[float]) -> float | None:
    if len(xs) < 2:
        return None
    med = _median(xs)
    if not med:
        return None
    return (max(xs) - min(xs)) / med


def resolve_objects(phrase: str, sides: list[dict[str, Any]], head: str | None = None, specific: bool = False) -> dict[str, Any]:
    """Full noun phrase, not a stripped head. A bare noun whose heights scatter is underspecified.
    A specific phrase keeps the publisher medians when they lie within ARTIFACT_REL, and a missing mass
    is the wood shell of the agreed box when two handbooks agree on the named wood.
    """
    words = _content_words(phrase)
    label = (head or " ".join(words) or phrase).strip().lower()
    empty = {"ok": [], "ask": False, "held": [{"head": label, "property": "dimensions", "reason": "two_publishers_required"}],
             "calls_llm": False, "supabase_write": False}
    if not words:
        return empty
    per: list[tuple[str, str, list[dict[str, Any]]]] = []
    heights: list[float] = []
    for side in sides:
        if not isinstance(side, dict):
            continue
        matched = []
        for rec in side.get("records") or []:
            if not isinstance(rec, dict):
                continue
            # A picture is named in the title. A real object's description may mention a drawing of it.
            if _SKIP.search((str(rec.get("title") or "") + " " + str(rec.get("objectType") or "")).lower()):
                continue
            blob = (_blob(rec) + " " + " ".join(str(x) for x in (rec.get("materials") or []))).lower()
            if any(w not in blob for w in words):
                continue
            one = _one_record(rec)
            if not one:
                continue
            one["species"] = _species(blob)
            matched.append(one)
            if "height" in one:
                heights.append(one["height"])
        if matched:
            per.append((str(side.get("id") or ""), str(side.get("url") or ""), matched))
    spread = _spread(heights)
    if not specific and len(words) == 1 and spread is not None and spread > BROAD_SPREAD:
        return {"ok": [], "ask": True, "word": words[0], "spread": round(spread, 4),
                "held": [{"head": label, "property": "kind", "reason": "underspecified", "spread": round(spread, 4)}],
                "calls_llm": False, "supabase_write": False}
    # A search also returns parts and pictures. Keep the cluster of full-size specimens:
    # the agreeing group whose heights are the larger ones, not a handful of mechanisms.
    sized = [(sid, url, m) for sid, url, matched in per for m in matched if isinstance(m.get("height"), (int, float))]
    if len(sized) >= 2:
        best: list[tuple[str, str, dict[str, Any]]] = []
        best_key: tuple[int, float] = (0, 0.0)
        for _, _, pivot in sized:
            group = [row for row in sized if _agree_num(row[2]["height"], pivot["height"], 0.35)]
            pubs = len({row[0] for row in group})
            if pubs < 2:
                continue
            key = (pubs, _median([row[2]["height"] for row in group]) or 0.0)
            if key > best_key:
                best, best_key = group, key
        if best:
            grouped: dict[tuple[str, str], list[dict[str, Any]]] = {}
            for sid, url, m in best:
                grouped.setdefault((sid, url), []).append(m)
            per = [(sid, url, ms) for (sid, url), ms in grouped.items()]
    medians: list[tuple[str, str, dict[str, float]]] = []
    species_all: list[str] = []
    for sid, url, matched in per:
        med: dict[str, float] = {}
        for prop in ("height", "width", "depth", "mass"):
            xs = [m[prop] for m in matched if isinstance(m.get(prop), (int, float))]
            got = _median(xs)
            if got is not None:
                med[prop] = got
        for m in matched:
            for s in m.get("species") or []:
                if s not in species_all:
                    species_all.append(s)
        if med:
            medians.append((sid, url, med))
    rows = agree_objects(label, medians, ARTIFACT_REL) if len(medians) >= 2 else []
    spoken = " ".join(words)
    if rows and not any(r["property"] == "mass" for r in rows):
        by = {r["property"]: r for r in rows}
        geom = {k: by[k]["value"] for k in ("height", "width", "depth") if k in by}
        # A shell mass needs a depth that two publishers already agreed. One publisher's depth is not copied across.
        mass = _mass_from_materials(geom, species_all) if "depth" in by and "height" in by and "width" in by else None
        if mass and mass > 0:
            pubs: list[dict[str, Any]] = []
            seen: set[tuple[Any, Any]] = set()
            for prop in ("height", "width", "depth"):
                for p in by[prop]["publishers"]:
                    ident = (p.get("id"), p.get("url"))
                    if ident in seen:
                        continue
                    seen.add(ident)
                    pubs.append(p)
            pubs.append(_pub("toolbox", PUBLISHERS["toolbox"]["license_url"]))
            pubs.append(_pub("wooddb", PUBLISHERS["wooddb"]["license_url"]))
            rows.append(_fact(label, "mass", round(mass, 1), "kg", pubs))
    for row in rows:
        row["average"] = True
        row["phrase"] = spoken
        row["head"] = label
    if not rows or not any(r["property"] == "mass" for r in rows) or not any(r["property"] == "height" for r in rows):
        return empty
    packed = gilligan(rows)
    packed["ask"] = False
    packed["word"] = spoken
    return packed


def fetch_objects(head: str, http: Http = _http) -> dict[str, Any]:
    q = urllib.parse.quote(head)
    sides: list[tuple[str, str, dict[str, float]]] = []
    vam_url = f"https://api.vam.ac.uk/v2/objects/search?q={q}&page_size=8"
    try:
        search = json.loads(http(vam_url))
        recs = []
        for hit in (search.get("records") or [])[:6]:
            sysn = hit.get("systemNumber")
            if not sysn:
                continue
            obj = json.loads(http(f"https://api.vam.ac.uk/v2/object/{urllib.parse.quote(str(sysn))}"))
            rec = obj.get("record") or {}
            dims = []
            for d in rec.get("dimensions") or []:
                if str(d.get("part") or "").lower() in ("crate",):
                    continue
                dims.append({"dimension": d.get("dimension"), "value": d.get("value"), "unit": d.get("unit"), "part": d.get("part") or ""})
            recs.append({"title": rec.get("_primaryTitle") or hit.get("_primaryTitle") or "",
                         "objectType": rec.get("objectType") or hit.get("objectType") or "",
                         "dimensions": dims})
        got = museum_measures(recs, head)
        if got:
            sides.append(("vam", vam_url, got))
    except Exception:
        pass
    artic_url = ("https://api.artic.edu/api/v1/artworks/search?q=" + q
                 + "&limit=20&fields=id,title,dimensions,classification_title,artwork_type_title")
    try:
        data = json.loads(http(artic_url)).get("data") or []
        recs = []
        for a in data:
            text = str(a.get("dimensions") or "")
            # "128.9 × 143.2 cm" or "H. 50 cm"
            nums = re.findall(r"(\d+(?:\.\d+)?)\s*(?:×|x)?\s*(?:cm|mm)?", text)
            # Prefer explicit centimetre pairs in the first measurement clause.
            cm = re.findall(r"(\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)(?:\s*×\s*(\d+(?:\.\d+)?))?\s*cm", text)
            dims = []
            if cm:
                h, w, d = cm[0]
                dims.append({"dimension": "Height", "value": h, "unit": "cm", "part": ""})
                dims.append({"dimension": "Width", "value": w, "unit": "cm", "part": ""})
                if d:
                    dims.append({"dimension": "Depth", "value": d, "unit": "cm", "part": ""})
            elif nums:
                continue
            recs.append({"title": a.get("title") or "", "objectType": a.get("classification_title") or "",
                         "classification": a.get("artwork_type_title") or "", "dimensions": dims})
        got = museum_measures(recs, head)
        if got:
            sides.append(("artic", artic_url, got))
    except Exception:
        pass
    if len(sides) < 2:
        return {"ok": [], "held": [{"head": head.lower(), "property": "dimensions", "reason": "two_publishers_required",
                                    "publishers": [s[0] for s in sides]}], "calls_llm": False, "supabase_write": False}
    packed = gilligan(agree_objects(head, sides))
    if packed.get("ok") and not kind_accepts(head, packed["ok"]):
        return {"ok": [], "held": [{"head": head.lower(), "property": "kind", "reason": "kind_scale",
                                    "values": [r.get("value") for r in packed["ok"] if r.get("property") == "height"]}],
                "calls_llm": False, "supabase_write": False}
    return packed


# ---------------------------------------------------------------- celestial body: IMCCE ssoCard and NASA/JPL SBDB (asteroids / dwarf planets)

def parse_ssocard(raw: str, url: str) -> dict[str, Any] | None:
    """Radius and mass from an IMCCE ssoCard, when that card publishes both."""
    try:
        card = json.loads(raw)
    except Exception:
        return None
    phys = ((card.get("parameters") or {}).get("physical") or {})
    diam = (phys.get("diameter") or {}).get("value")
    mass = (phys.get("mass") or {}).get("value")
    if not diam or not mass:
        return None
    return {"radius_m": float(diam) * 500.0, "mass_kg": float(mass), "url": url,
            "type": str(card.get("type") or ""), "name": str(card.get("name") or "")}


def parse_quaero_sso(raw: str) -> dict[str, Any] | None:
    """Identity only. Quaero names a satellite; it does not publish mass or radius."""
    try:
        data = json.loads(raw)
    except Exception:
        return None
    rows = data.get("data") if isinstance(data, dict) else None
    if isinstance(data, dict) and data.get("type"):
        rows = [data]
    if not rows:
        return None
    row = rows[0]
    return {"id": row.get("id"), "name": row.get("name"), "type": row.get("type"),
            "has_mass": False, "has_radius": False}


def agree_body(name: str, sides: list[dict[str, Any]]) -> dict[str, Any]:
    """sides: publisher rows with radius_m and mass_kg. Two different non-blocked hosts, or hold."""
    usable = []
    for side in sides:
        if not isinstance(side, dict) or side.get("radius_m") is None or side.get("mass_kg") is None:
            continue
        url = str(side.get("url") or "")
        if _blocked(url):
            continue
        usable.append(side)
    hosts = []
    for side in usable:
        h = _host(str(side.get("url") or "")) or str(side.get("host") or "")
        if h and h not in hosts:
            hosts.append(h)
    if len(hosts) < 2:
        return {"ok": [], "held": [{"head": name.lower(), "property": "radius", "reason": "two_publishers_required",
                                    "hosts": hosts, "cors_note": "a catalog counts only when the phone can read it"}],
                "calls_llm": False, "supabase_write": False}
    radii = [float(s["radius_m"]) for s in usable]
    masses = [float(s["mass_kg"]) for s in usable]
    if not all(_agree_num(radii[0], r, REL) for r in radii[1:]) or not all(_agree_num(masses[0], m, REL) for m in masses[1:]):
        return {"ok": [], "held": [{"head": name.lower(), "property": "radius", "reason": "publishers_disagree"}],
                "calls_llm": False, "supabase_write": False}
    pubs = [_pub(str(s.get("id") or "imcce"), str(s["url"])) for s in usable[:2]]
    radius = sum(radii) / len(radii)
    mass = sum(masses) / len(masses)
    gm = 6.67430e-11 * mass
    head = name.lower()
    return gilligan([
        _fact(head, "radius", round(radius, 1), "m", pubs),
        _fact(head, "mass", mass, "kg", pubs),
        _fact(head, "gm", gm, "m3/s2", pubs),
    ])


def fetch_body(name: str, http: Http = _http) -> dict[str, Any]:
    """Radius and GM only from two CORS-readable catalogs that both publish them.

    IMCCE ssoCard sends Access-Control-Allow-Origin: * and publishes diameter and mass for
    many small bodies. A planetary-satellite name often 404s there, and a shared name can
    resolve to an asteroid instead of the moon. SsODNet Quaero (also CORS *) can identify
    a satellite and does not publish mass or radius. NASA/JPL SBDB JSON sends no
    Access-Control-Allow-Origin, so the phone cannot use it. One catalog is not agreement.
    """
    card_url = "https://ssp.imcce.fr/webservices/ssodnet/api/ssocard/" + urllib.parse.quote(name)
    quaero_url = "https://api.ssodnet.imcce.fr/quaero/1/sso?q=" + urllib.parse.quote(name) + "&type=Satellite&limit=1"
    imcce = None
    try:
        imcce = parse_ssocard(http(card_url), card_url)
    except Exception:
        imcce = None
    quaero = None
    try:
        quaero = parse_quaero_sso(http(quaero_url))
    except Exception:
        quaero = None
    if imcce and quaero and str(quaero.get("type") or "").lower() == "satellite" and str(imcce.get("type") or "").lower() != "satellite":
        # The card is a different body that shares the name (an asteroid, not the moon).
        imcce = None
    sides = []
    if imcce:
        sides.append({"id": "imcce", "url": imcce["url"], "radius_m": imcce["radius_m"], "mass_kg": imcce["mass_kg"]})
    # Quaero identifies; it does not add a radius. JPL is not readable on the phone.
    agreed = agree_body(name, sides)
    if not agreed.get("ok"):
        agreed["held"] = agreed.get("held") or []
        if agreed["held"]:
            agreed["held"][0]["imcce_numbers"] = bool(imcce)
            agreed["held"][0]["quaero_type"] = (quaero or {}).get("type")
            agreed["held"][0]["jpl_cors"] = False
    return agreed


def parse_nhtsa_specs(raw: str) -> dict[str, float]:
    """Canadian vehicle specifications as NHTSA vPIC publishes them (cm and kg)."""
    try:
        data = json.loads(raw)
    except Exception:
        return {}
    rows = data.get("Results") or data.get("results") or []
    buckets: dict[str, list[float]] = {"height": [], "width": [], "depth": [], "mass": []}
    for rec in rows:
        specs = rec.get("Specs") if isinstance(rec, dict) else None
        if not isinstance(specs, list):
            continue
        got = {}
        for item in specs:
            if not isinstance(item, dict):
                continue
            name = str(item.get("Name") or "")
            try:
                val = float(item.get("Value"))
            except (TypeError, ValueError):
                continue
            got[name] = val
        # OL overall length, OW width, OH height, in centimetres; CW curb weight in kilograms.
        if "OH" in got:
            buckets["height"].append(got["OH"] / 100.0)
        if "OW" in got:
            buckets["width"].append(got["OW"] / 100.0)
        if "OL" in got:
            buckets["depth"].append(got["OL"] / 100.0)
        if "CW" in got and got["CW"] > 0:
            buckets["mass"].append(got["CW"])
    return {k: v for k, v in ((key, _median(xs)) for key, xs in buckets.items()) if v}


def parse_epa_vehicle(raw: str) -> dict[str, Any]:
    """FuelEconomy.gov vehicle record. It publishes a size class. Dimensions are kept only if present."""
    try:
        data = json.loads(raw)
    except Exception:
        return {}
    if not isinstance(data, dict):
        return {}
    out: dict[str, Any] = {}
    if data.get("VClass"):
        out["vclass"] = str(data["VClass"])
    for src, dest, scale in (("height", "height", 1.0), ("width", "width", 1.0), ("length", "depth", 1.0), ("curbWeight", "mass", 1.0)):
        if data.get(src) not in (None, ""):
            try:
                out[dest] = float(data[src]) * scale
            except (TypeError, ValueError):
                pass
    return out


def agree_vehicle(head: str, nhtsa: dict[str, float], epa: dict[str, Any], nhtsa_url: str, epa_url: str) -> dict[str, Any]:
    """A number is admitted only when both government hosts publish it and they agree.
    FuelEconomy.gov currently publishes the size class and not the curb weight, so a class
    word with no shared number holds."""
    pubs = [_pub("nhtsa", nhtsa_url), _pub("epa", epa_url)]
    rows = []
    for prop in ("height", "width", "depth", "mass"):
        if prop not in nhtsa or prop not in epa:
            continue
        if not _agree_num(float(nhtsa[prop]), float(epa[prop]), ARTIFACT_REL):
            continue
        mean = (float(nhtsa[prop]) + float(epa[prop])) / 2.0
        rows.append(_fact(head, prop, round(mean, 4), "kg" if prop == "mass" else "m", pubs))
    if not rows or not any(r["property"] == "mass" for r in rows):
        return {"ok": [], "ask": False, "held": [{"head": head.lower(), "property": "mass", "reason": "two_publishers_required",
                                                  "nhtsa": sorted(nhtsa), "epa": sorted(k for k in epa if k != "vclass"),
                                                  "vclass": epa.get("vclass")}],
                "calls_llm": False, "supabase_write": False}
    for row in rows:
        row["average"] = True
        row["phrase"] = head
    packed = gilligan(rows)
    packed["ask"] = False
    return packed


def vehicle_concept(head: str) -> bool:
    """True when the lexicon already maps this head to the vehicle concept. No noun list is added here."""
    try:
        table = json.loads((Path(__file__).with_name("concept_lexicon.json")).read_text(encoding="utf-8"))
    except Exception:
        return False
    return str(table.get(str(head or "").lower()) or "") == "N.CAR"


def lineage_of(publisher: dict[str, Any]) -> str:
    """One origin is one lineage. A mirror host of the same publisher does not count twice."""
    pid = str(publisher.get("id") or "").strip().lower()
    if pid:
        return pid
    host = str(publisher.get("host") or _host(str(publisher.get("url") or ""))).lower()
    if host.startswith("www."):
        host = host[4:]
    return host


def independent_lineages(fact: dict[str, Any]) -> list[str]:
    found: list[str] = []
    for raw in fact.get("publishers") or []:
        if not isinstance(raw, dict):
            continue
        url = str(raw.get("url") or "")
        if _blocked(url) or _blocked("https://" + str(raw.get("host") or "")):
            continue
        if str(raw.get("id") or "") in ("wikipedia", "wikidata"):
            continue
        lin = lineage_of(raw)
        if lin and lin not in found:
            found.append(lin)
    return found


def note_sources(ledger: dict[str, Any] | None, facts: list[dict[str, Any]], *, disagreed: bool = False, admitted: bool = False, rejected: bool = False) -> dict[str, Any]:
    """Persisted trust. A lineage that is not trusted becomes trusted only when an admit
    also contains a different lineage that is already trusted. The first admit of two
    independent lineages is that trusted set. A second host of the same lineage is not
    a new source. A disagreement or a rejection never grants trust."""
    book = dict(ledger or {})
    rows = dict(book.get("sources") or {})
    for fact in facts or []:
        if not isinstance(fact, dict):
            continue
        lins = independent_lineages(fact)
        prior = {lin for lin in lins if (rows.get(lin) or {}).get("trusted")}
        any_trusted = any(bool((row or {}).get("trusted")) for row in rows.values())
        seed = bool(admitted and len(lins) >= 2 and not any_trusted)
        seen: set[str] = set()
        for raw in fact.get("publishers") or []:
            if not isinstance(raw, dict):
                continue
            lin = lineage_of(raw)
            if not lin or lin in ("wikipedia", "wikidata") or lin in seen:
                continue
            seen.add(lin)
            row = dict(rows.get(lin) or {"lineage": lin, "agrees": 0, "conflicts": 0, "admits": 0, "rejected": 0, "trusted": False})
            if disagreed:
                row["conflicts"] = int(row.get("conflicts") or 0) + 1
            elif admitted and len(lins) >= 2:
                row["agrees"] = int(row.get("agrees") or 0) + 1
                row["admits"] = int(row.get("admits") or 0) + 1
                others = [x for x in lins if x != lin]
                if row.get("trusted") or any(x in prior for x in others) or seed:
                    row["trusted"] = True
            elif rejected or (admitted and len(lins) < 2):
                row["rejected"] = int(row.get("rejected") or 0) + 1
            rows[lin] = row
    book["sources"] = rows
    book["calls_llm"] = False
    book["supabase_write"] = False
    return book


def record_outcome(ledger: dict[str, Any] | None, method: str, rule: str, facts: list[dict[str, Any]] | None = None, *, disagreed: bool = False, admitted: bool = False) -> dict[str, Any]:
    """The source ledger and the method counts. Trust moves on an admit, a rejection, or a disagreement."""
    rule = str(rule or "")
    admit = bool(admitted or rule in ("ATHENA-ADMITTED", "GILLIGAN-DERIVED"))
    disagree = bool(disagreed or rule == "ATHENA-DISAGREEMENT")
    reject = rule not in ("ATHENA-PROPOSED", "ATHENA-SIMULATED", "GILLIGAN-SIMULATED", "ATHENA-DERIVED") and not admit and not disagree
    if admit and method == "lookup":
        book = note_sources(ledger, facts or [], admitted=True)
    elif disagree:
        book = note_sources(ledger, facts or [], disagreed=True)
    elif reject:
        book = note_sources(ledger, facts or [], rejected=True)
    else:
        book = note_sources(ledger, [])
    methods = dict(book.get("methods") or {})
    row = dict(methods.get(method) or {"method": method, "proposed": 0, "rejected": 0, "simulated": 0, "admitted": 0})
    if rule == "ATHENA-PROPOSED":
        row["proposed"] = int(row.get("proposed") or 0) + 1
    elif rule in ("ATHENA-SIMULATED", "GILLIGAN-SIMULATED"):
        row["simulated"] = int(row.get("simulated") or 0) + 1
    elif admit or rule == "ATHENA-DERIVED":
        row["admitted"] = int(row.get("admitted") or 0) + 1
    else:
        row["rejected"] = int(row.get("rejected") or 0) + 1
    methods[method] = row
    book["methods"] = methods
    return book


def propose_rows(facts: list[dict[str, Any]], question: str = "") -> dict[str, Any]:
    """A structured proposal. The clause is the atom's fields, not a sentence that is parsed back."""
    proposals, rejected = [], []
    for fact in facts:
        if not isinstance(fact, dict):
            continue
        lins = independent_lineages(fact)
        atom = {"predicate": fact.get("property"), "args": [fact.get("head"), fact.get("value")], "polarity": "pos", "unit": fact.get("unit")}
        clause = {"property": fact.get("property"), "head": fact.get("head"), "value": fact.get("value"), "unit": fact.get("unit")}
        if len(lins) < 2 or clause["value"] != atom["args"][1] or clause["head"] != atom["args"][0]:
            rejected.append({"head": fact.get("head"), "property": fact.get("property"), "rule": "GILLIGAN-LINEAGE", "lineages": lins})
            continue
        prop, head, value = fact.get("property"), fact.get("head"), fact.get("value")
        shown = str(value) + ((" " + str(fact.get("unit"))) if fact.get("unit") else "")
        frame = {"kriya": "be", "polarity": "pos",
                 "kartr": {"text": "the " + str(prop) + " of " + str(head), "head": str(prop), "det": "the",
                           "of": {"text": str(head), "head": str(head)}},
                 "pred": {"type": "np", "text": shown, "head": str(value)}}
        shown_claim = "The " + str(prop) + " of " + str(head) + " is " + shown + "."
        from rmc_engine_v1.athena_gate import gate_claim
        anchors = [{"id": str(pub.get("publisher") or pub.get("host") or "anchor"), "text": shown_claim, "source": "hosted"} for pub in (fact.get("publishers") or []) if isinstance(pub, dict)]
        gated = gate_claim(shown_claim, question or ("What is the " + str(prop) + " of " + str(head) + "?"), anchors or [{"id": "claim", "text": shown_claim, "source": "hosted"}], frame)
        if not gated.get("parsed") or gated.get("drift") != "clean" or not gated.get("gilligan_ok"):
            rejected.append({"head": head, "property": prop, "rule": gated.get("gilligan") or "GILLIGAN-UNREAD", "drift": gated.get("drift")})
            continue
        proposals.append({
            "schema": SCHEMA, "head": head, "property": prop, "value": value,
            "unit": fact.get("unit"), "hosts": fact.get("hosts") or [], "publishers": fact.get("publishers") or [],
            "lineages": lins, "k": len(lins), "atom": atom, "clause": clause, "frame": frame, "question": question,
            "admitted": False, "phone_remember": False, "supabase_write": False, "calls_llm": False,
            "store": "proposal", "method": "lookup", "gilligan": gated.get("gilligan"),
            "packet": gated.get("packet"), "drift": gated.get("drift"), "epsilon_s": gated.get("epsilon_s"),
        })
    return {"proposals": proposals, "rejected": rejected, "calls_llm": False, "supabase_write": False}


def _personal(question: str) -> bool:
    return bool(re.search(r"\b(my|our)\b", str(question or ""), re.I))


def fill_gap(gap: dict[str, Any], http: Http = _http, ledger: dict[str, Any] | None = None) -> dict[str, Any]:
    """One generic step. Lookup, on-device simulate, or neither. Nothing is written."""
    gap = gap if isinstance(gap, dict) else {}
    question = str(gap.get("question") or "")
    sim = gap.get("sim") if isinstance(gap.get("sim"), dict) else {}
    frame = gap.get("qframe") if isinstance(gap.get("qframe"), dict) else None
    base = {"calls_llm": False, "supabase_write": False, "phone_remember": False, "question": question}
    if _personal(question):
        return {**base, "ok": [], "proposals": [], "rule": "ATHENA-PERSONAL", "ledger": ledger or {}}
    from rmc_engine_v1.sim_device import plan, tip_check
    if frame or not sim.get("reason"):
        planned = plan(question, frame)
    else:
        planned = {"ok": False, "reason": sim.get("reason"), "substance": sim.get("substance"), "body": sim.get("body")}
    if planned.get("ok") and planned.get("solver") in ("mujoco_wasm", "sympy_pyodide"):
        scene = planned.get("scene") if isinstance(planned.get("scene"), dict) else {}
        chk = tip_check(scene) if scene.get("action") == "push" else None
        return {**base, "ok": [], "proposals": [], "method": "simulate", "rule": "ATHENA-SIMULATED",
                "outcome": (chk or {}).get("outcome"), "solver": planned.get("solver"), "ledger": ledger or {}}
    reason = str(sim.get("reason") or planned.get("reason") or "")
    head = str(sim.get("substance") or sim.get("body") or planned.get("substance") or planned.get("body") or "").strip()
    from rmc_engine_v1.relation_echo import asked as _asked_relation
    asked_rel = _asked_relation(question)
    if asked_rel.get("relation") in {"definition", "identify"} and not reason:
        subject = " ".join(str(part) for part in (asked_rel.get("subject") or []) if str(part).strip()) or head
        if subject:
            from rmc_engine_v1.athena_gather import gather
            got = gather(subject, http=http, prompt=question, network=True)
            admitted = [c for c in (got.get("clauses") or []) if isinstance(c, dict) and c.get("admitted") is True and str(c.get("source_url") or "").startswith(("http://", "https://"))]
            if not admitted:
                book = record_outcome(ledger, "lookup", "ATHENA-NO-AGREEMENT", [])
                return {**base, "ok": [], "proposals": [], "held": got.get("clauses") or [], "ledger": book, "rule": "ATHENA-NO-AGREEMENT", "method": "lookup"}
            facts = [{"text": c.get("text"), "source_url": c.get("source_url"), "publishers": c.get("publishers") or [], "head": subject, "gilligan": c.get("gilligan"), "epsilon_s": c.get("epsilon_s")} for c in admitted]
            book = record_outcome(ledger, "lookup", "ATHENA-DEFINITION-SOURCED", [])
            return {**base, "ok": facts, "proposals": [], "held": [], "ledger": book, "rule": "ATHENA-DEFINITION-SOURCED", "method": "lookup"}
    if reason == "unknown_substance" and head:
        got = fetch_chemical(head, http)
    elif reason in ("unknown_body", "property_missing") and head:
        got = fetch_objects(head, http)
    else:
        return {**base, "ok": [], "proposals": [], "rule": "ATHENA-NOT-RESEARCHABLE", "reason": reason or "no_gap", "ledger": ledger or {}}
    held = got.get("held") or []
    disagree = any(str(h.get("reason") or "") == "publishers_disagree" for h in held if isinstance(h, dict))
    if disagree or not got.get("ok"):
        rule = "ATHENA-DISAGREEMENT" if disagree else "ATHENA-NO-AGREEMENT"
        book = record_outcome(ledger, "lookup", rule, got.get("ok") or [], disagreed=disagree)
        return {**base, "ok": [], "proposals": [], "held": held, "ledger": book, "rule": rule, "method": "lookup"}
    proposed = propose_rows(got.get("ok") or [], question)
    book = record_outcome(ledger, "lookup", "ATHENA-PROPOSED", got.get("ok") or [])
    return {**base, "ok": got.get("ok") or [], "proposals": proposed["proposals"], "rejected": proposed["rejected"],
            "held": held, "ledger": book, "rule": "ATHENA-PROPOSED", "method": "lookup"}


_BACKOFF = (0, 30, 120, 600)
_MAX_ATTEMPTS = 4


def tick_gaps(gaps: list[dict[str, Any]], *, now: float = 0, http: Http = _http, cancelled: list[str] | None = None,
              ledger: dict[str, Any] | None = None) -> dict[str, Any]:
    """One idle pass. Dedupes, backs off, and does not write."""
    seen: set[str] = set()
    stop = {str(x) for x in (cancelled or [])}
    log: list[dict[str, Any]] = []
    proposals: list[dict[str, Any]] = []
    book = dict(ledger or {})
    for gap in gaps or []:
        if not isinstance(gap, dict):
            continue
        key = " ".join(str(gap.get("question") or "").lower().split()).rstrip("?.!")
        if not key or key in seen:
            log.append({"key": key, "rule": "ATHENA-DEDUPED", "calls_llm": False})
            continue
        seen.add(key)
        if key in stop:
            log.append({"key": key, "rule": "ATHENA-CANCELLED", "calls_llm": False})
            continue
        attempts = int(gap.get("attempts") or 0)
        last = float(gap.get("last_at") or 0)
        wait = _BACKOFF[min(attempts, len(_BACKOFF) - 1)]
        if attempts and now < last + wait:
            log.append({"key": key, "rule": "ATHENA-BACKOFF", "calls_llm": False})
            continue
        if attempts >= _MAX_ATTEMPTS:
            log.append({"key": key, "rule": "ATHENA-EXHAUSTED", "calls_llm": False})
            continue
        found = fill_gap(gap, http, book)
        book = found.get("ledger") or book
        gap["attempts"] = attempts + 1
        gap["last_at"] = now
        gap["research_rule"] = found.get("rule")
        if found.get("proposals"):
            proposals.extend(found["proposals"])
        log.append({"key": key, "rule": found.get("rule"), "method": found.get("method"), "n": len(found.get("proposals") or []), "calls_llm": False})
    return {"log": log, "proposals": proposals, "ledger": book, "calls_llm": False, "supabase_write": False, "phone_remember": False}


def _leading_number(text: str) -> float | None:
    s = str(text or "").strip()
    buf = []
    for ch in s:
        if ch.isdigit() or (ch == "." and "." not in buf):
            buf.append(ch)
        elif buf:
            break
        elif ch in "+-":
            buf.append(ch)
        else:
            break
    if not buf or buf == ["."] or buf == ["-"]:
        return None
    try:
        return float("".join(buf))
    except ValueError:
        return None


def _density_kg_m3(text: str) -> float | None:
    raw = str(text or "")
    n = _leading_number(raw)
    if n is None or n <= 0:
        return None
    low = raw.lower()
    if "kg/m" in low:
        return n
    if "g/cm" in low or "g/cu" in low or "g/ml" in low or n < 30:
        return n * 1000.0
    return n


def _walk_density(node: Any, refs: dict[int, dict[str, Any]], out: list[dict[str, Any]]) -> None:
    if isinstance(node, list):
        for item in node:
            _walk_density(item, refs, out)
        return
    if not isinstance(node, dict):
        return
    if str(node.get("TOCHeading") or "") == "Density":
        for info in node.get("Information") or []:
            if not isinstance(info, dict):
                continue
            ref = refs.get(int(info.get("ReferenceNumber") or 0)) or {}
            url = str(ref.get("URL") or "")
            host = _host(url)
            publisher = str(ref.get("SourceName") or "")
            values = (((info.get("Value") or {}).get("StringWithMarkup")) or [])
            for item in values:
                rho = _density_kg_m3(str((item or {}).get("String") or ""))
                if rho and host and publisher and not _blocked(url):
                    out.append({"value": rho, "host": host, "publisher": publisher, "url": url})
    for key in ("Record", "Section"):
        if key in node:
            _walk_density(node.get(key), refs, out)


def admit_density(name: str, raw: str, question: str = "") -> dict[str, Any]:
    """Admit a density only when two independent publishers in a gathered record agree and Gilligan passes."""
    try:
        doc = json.loads(raw or "")
    except Exception:
        return {"ok": False, "fact": None, "reason": "unreadable", "calls_llm": False}
    refs = {}
    for ref in doc.get("Record", {}).get("Reference") or []:
        if isinstance(ref, dict) and ref.get("ReferenceNumber") is not None:
            refs[int(ref["ReferenceNumber"])] = ref
    found: list[dict[str, Any]] = []
    _walk_density(doc, refs, found)
    by_host: dict[str, dict[str, Any]] = {}
    for row in found:
        by_host.setdefault(row["host"], row)
    rows = list(by_host.values())
    packed = gilligan([{
        "head": name, "property": "density", "value": row["value"],
        "publishers": [{"publisher": row["publisher"], "host": row["host"], "url": row["url"]} for row in rows],
    }])
    if not packed.get("ok") or len(rows) < 2:
        return {"ok": False, "fact": None, "reason": "two_publishers_required", "rows": rows, "calls_llm": False}
    vals = [float(row["value"]) for row in rows]
    lo, hi = min(vals), max(vals)
    if lo and (hi - lo) / lo > REL:
        return {"ok": False, "fact": None, "reason": "publishers_disagree", "lo": lo, "hi": hi, "rows": rows, "calls_llm": False}
    rho = sum(vals) / len(vals)
    claim = "The density of " + str(name) + " is " + str(round(rho, 3)) + " kilograms per cubic meter."
    from rmc_engine_v1.athena_gate import gate_claim
    gated = gate_claim(claim, question or ("What is the density of " + str(name) + "?"), [{"id": "density", "text": claim, "source": "athena"}], None)
    if gated.get("drift") != "clean" or gated.get("gilligan_ok") is not True:
        return {"ok": False, "fact": None, "reason": "gilligan", "gate": gated, "calls_llm": False}
    fact = {
        "head": name, "property": "density", "value": rho, "unit": "kg/m^3",
        "publishers": [{"publisher": row["publisher"], "host": row["host"], "url": row["url"]} for row in rows],
        "gilligan_ok": True, "text": claim, "fact": False, "may_store_as_fact": False,
    }
    return {"ok": True, "fact": fact, "rho": rho, "calls_llm": False}


def facts_for(kind: str, name: str, http: Http = _http) -> dict[str, Any]:
    if kind == "chemical":
        return fetch_chemical(name, http)
    if kind == "object":
        return fetch_objects(name, http)
    if kind == "body":
        return fetch_body(name, http)
    return {"ok": [], "held": [{"reason": "unknown_kind", "kind": kind}], "calls_llm": False, "supabase_write": False}
