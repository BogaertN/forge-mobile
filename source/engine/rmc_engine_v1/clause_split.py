"""4.9.238 (Nic): a concessive or causal sentence is read as its clauses.

"Even though X, Y because Z" is the concessive clause X, the main clause Y and its hetu (cause) Z. Only the subordinators
split: "even though", "although", an initial "though", and "because" (never "because of", a prepositional cause inside one
clause). A part shorter than two words is not split off. This is the exact mirror of src/qframe.js splitClauses, so the
phone's clause records and the engine's sentence parts carry the same texts. Deterministic; no model; no word list of
topics. The split reads words. It does not use a regular expression.
"""
from __future__ import annotations

from typing import Any


def _bare(sentence: Any) -> str:
    text = str(sentence or "").strip()
    while text and text[-1] in ".!?":
        text = text[:-1].rstrip()
    return text


def _words(text: str) -> list[str]:
    return [part for part in text.split() if part]


def _lower_words(text: str) -> list[str]:
    return [part.lower().strip(",") for part in _words(text)]


def _leading(text: str, markers: tuple[str, ...]) -> tuple[str, str] | None:
    low = text.lower()
    for marker in markers:
        prefix = marker + " "
        if not low.startswith(prefix):
            continue
        rest = text[len(prefix):]
        comma = rest.find(",")
        if comma < 0:
            return None
        return rest[:comma].strip(), rest[comma + 1:].strip()
    return None


def _later(text: str, marker: str, refuse_next: str | None = None) -> tuple[str, str] | None:
    words = _words(text)
    lowered = _lower_words(text)
    needle = marker.split()
    for i in range(1, len(words)):
        if lowered[i:i + len(needle)] != needle:
            continue
        if refuse_next and i + len(needle) < len(lowered) and lowered[i + len(needle)] == refuse_next:
            continue
        left = " ".join(words[:i]).rstrip(",").strip()
        right = " ".join(words[i + len(needle):]).strip()
        return left, right
    return None


def split_clauses(sentence: Any, link: str | None = None) -> list[dict[str, str]]:
    text = _bare(sentence)
    own = link or "main"
    found = _leading(text, ("even though", "although", "though"))
    links = ("concessive", None)
    if not found:
        found = _leading(text, ("because",))
        links = ("hetu", None)
        if found and _lower_words(found[0])[:1] == ["of"]:
            found = None
    if not found:
        found = _later(text, "even though") or _later(text, "although")
        links = (None, "concessive")
    if not found:
        found = _later(text, "because", "of")
        links = (None, "hetu")
    if found:
        left, right = found
        if len(_words(left)) >= 2 and len(_words(right)) >= 2:
            return split_clauses(left, links[0] or own) + split_clauses(right, links[1] or own)
    return [{"text": text, "link": own}]
