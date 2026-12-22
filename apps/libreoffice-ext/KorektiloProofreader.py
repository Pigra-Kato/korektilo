# -*- coding: utf-8 -*-
"""
Korektilo — Native LibreOffice Writer Esperanto Grammar Checker (XProofreader).
Works seamlessly alongside LibreOffice's built-in Esperanto spelling dictionary (eo.dic)
to underline Esperanto grammar errors in blue directly inside LibreOffice Writer!
"""

import re
import uno
import unohelper
from com.sun.star.lang import Locale, XServiceInfo, XServiceDisplayName
from com.sun.star.linguistic2 import ProofreadingResult, SingleProofreadingError, XProofreader
from com.sun.star.text.TextMarkupType import PROOFREADING

NON_ACC_PREPS = {
    "al", "de", "da", "el", "kun", "per", "por", "pro", "pri", "sen",
    "ĝis", "dum", "krom", "laŭ", "malgraŭ", "anstataŭ", "po", "ekde", "ĉe",
}
MODAL_VERBS = {
    "povas", "povis", "povos", "povus", "devas", "devis", "devos", "devus",
    "volas", "volis", "volos", "volus", "ŝatas", "ŝatis", "ŝatos", "ŝatus",
}
TRANSITIVE_VERBS = {
    "amas", "amis", "vidas", "vidis", "havas", "havis", "legas", "legis",
    "skribas", "skribis", "uzas", "uzis", "testas", "testis", "donas", "donos",
    "ricevas", "ricevi", "eniras", "eniris", "trovas", "trovis", "korektas",
}
QUANTITY_WORDS = {"multe", "iom", "kiom", "tiom", "neniom", "ĉiom", "kelke", "sufiĉe", "tro", "plena"}
WORD_RE = re.compile(r"[a-zA-ZĉĝĥĵŝŭĈĜĤĴŜŬ]+")


def _make_error(start, length, rule_id, short_msg, full_msg, suggestions):
    err = SingleProofreadingError()
    err.nErrorStart = start
    err.nErrorLength = length
    err.nErrorType = PROOFREADING
    err.aRuleIdentifier = rule_id
    err.aShortComment = short_msg
    err.aFullComment = full_msg
    err.aSuggestions = tuple(suggestions)
    return err


def check_esperanto_grammar(text):
    tokens = [(m.group(0), m.group(0).lower(), m.start(), m.end()) for m in WORD_RE.finditer(text)]
    errors = []

    for i, (w, low, s, e) in enumerate(tokens):
        nxt = tokens[i + 1] if i + 1 < len(tokens) else None
        nxt2 = tokens[i + 2] if i + 2 < len(tokens) else None

        # 1. Preposition + forbidden accusative (-n)
        if low in NON_ACC_PREPS and nxt and re.search(r"(?:on|ojn|an|ajn)$", nxt[1]):
            fix = nxt[0][:-1]
            errors.append(_make_error(
                nxt[2], nxt[3] - nxt[2], "EO_PREP_ACC",
                "Akuzativo post prepozicio",
                f"Post «{w}» oni ne uzas akuzativon (-n).",
                [fix],
            ))

        # 2. Modal verb + finite verb instead of infinitive (-i)
        if low in MODAL_VERBS and nxt and re.search(r"(?:as|is|os|us)$", nxt[1]) and len(nxt[1]) >= 4:
            fix = nxt[0][:-2] + "i"
            errors.append(_make_error(
                nxt[2], nxt[3] - nxt[2], "EO_MODAL_INF",
                "Infinitivo (-i)",
                f"Post «{w}» la sekva verbo devas finiĝi per -i.",
                [fix],
            ))

        # 3. Quantity word + de + bare noun -> da
        if low in QUANTITY_WORDS and nxt and nxt[1] == "de" and nxt2 and re.search(r"(?:o|oj|on|ojn)$", nxt2[1]):
            errors.append(_make_error(
                nxt[2], nxt[3] - nxt[2], "EO_DA_DE",
                "Prepozicio «da»",
                f"Post «{w}» antaŭ nedifinita substantivo uzu «da».",
                ["da"],
            ))

        # 4. Transitive verb + "la" + nominative noun (missing -n)
        if low in TRANSITIVE_VERBS and nxt and nxt[1] == "la" and nxt2 and re.search(r"(?:o|oj)$", nxt2[1]):
            fix = nxt2[0] + "n"
            errors.append(_make_error(
                nxt2[2], nxt2[3] - nxt2[2], "EO_MISSING_ACC",
                "Mankas akuzativo (-n)",
                f"La rekta objekto post «{w} la» bezonas akuzativon (-n).",
                [fix],
            ))

    return errors


class KorektiloProofreader(unohelper.Base, XProofreader, XServiceInfo, XServiceDisplayName):
    def __init__(self, ctx):
        self.ctx = ctx

    def getImplementationName(self):
        return "com.pigrakato.korektilo.libreoffice.Proofreader"

    def supportsService(self, name):
        return name == "com.sun.star.linguistic2.Proofreader"

    def getSupportedServiceNames(self):
        return ("com.sun.star.linguistic2.Proofreader",)

    def getServiceDisplayName(self, locale):
        return "Korektilo (Esperanto)"

    def getLocales(self):
        return (Locale("eo", "", ""),)

    def hasLocale(self, locale):
        return locale.Language == "eo"

    def isSpellChecker(self):
        return False

    def doProofreading(self, doc_id, text, locale, start_pos, suggested_end, props):
        res = ProofreadingResult()
        res.aDocumentIdentifier = doc_id
        res.aText = text
        res.aLocale = locale
        res.nStartOfSentencePosition = start_pos
        res.nBehindEndOfSentencePosition = suggested_end
        res.nStartOfNextSentencePosition = suggested_end
        res.xProofreader = self
        if locale.Language == "eo":
            res.aErrors = tuple(check_esperanto_grammar(text))
        else:
            res.aErrors = ()
        return res

    def ignoreRule(self, rule_id, locale):
        pass

    def resetIgnoreRules(self):
        pass


g_ImplementationHelper = unohelper.ImplementationHelper()
g_ImplementationHelper.addImplementation(
    KorektiloProofreader,
    "com.pigrakato.korektilo.libreoffice.Proofreader",
    ("com.sun.star.linguistic2.Proofreader",),
)
