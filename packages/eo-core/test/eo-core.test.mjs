import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkText,
  createEmptyTypoProfile,
  detectEsperanto,
  isValidEsperantoWord,
  recordUserCorrection,
  suggestCorrections,
  xSystemToUnicode,
  mapSpanToOriginal,
} from '../dist/index.js';

test('language detector silently skips pure English text', async () => {
  const text = 'Hey everyone, just checking in to see if the meeting is still on for tomorrow afternoon.';
  const res = await checkText(text, { mode: 'auto', languageToolUrl: null });
  assert.equal(res.skipped, true);
  assert.equal(res.diagnostics.length, 0);
});

test('language detector detects Esperanto and preserves short Esperanto sentences in paragraph context', () => {
  const text = 'Saluton! Mi lernas Esperanton ĉiutage kaj mi tre ŝatas ĝin. Jes, bone!';
  const det = detectEsperanto(text);
  assert.equal(det.isEsperanto, true);
  assert.ok(det.segments.every((s) => s.isEsperanto), 'All Esperanto sentences should be marked Esperanto');
});

test('language detector handles mixed English + Esperanto paragraphs without flagging English', async () => {
  const text = [
    'This is an English paragraph explaining how the project works for new contributors.',
    'Mi iras kun amikon al la domo kaj mi povas faras tion.',
  ].join('\n');

  const res = await checkText(text, { mode: 'auto', languageToolUrl: null });
  assert.equal(res.skipped, false);
  const secondParaStart = text.indexOf('Mi iras');
  assert.ok(res.diagnostics.length >= 2, 'Should catch Esperanto grammar errors');
  for (const d of res.diagnostics) {
    assert.ok(d.offset >= secondParaStart, `Unexpected diagnostic in English paragraph: ${d.matchedText}`);
  }
});

test('x-system conversion maps offsets accurately back to original text', async () => {
  const text = 'Cxu vi povas faras tion kun amikon?';
  const conv = xSystemToUnicode(text);
  assert.equal(conv.unicode, 'Ĉu vi povas faras tion kun amikon?');
  assert.equal(conv.hadXSystem, true);

  const farasUniIdx = conv.unicode.indexOf('faras');
  const mapped = mapSpanToOriginal(farasUniIdx, 5, conv.toOriginalOffset);
  assert.equal(text.slice(mapped.offset, mapped.offset + mapped.length), 'faras');

  const res = await checkText(text, { mode: 'auto', xSystem: true, languageToolUrl: null });
  const modal = res.diagnostics.find((d) => d.ruleId === 'EO_MODAL_INFINITIVE');
  assert.ok(modal, 'Should detect modal + finite verb in x-system');
  assert.equal(text.slice(modal.offset, modal.offset + modal.length), 'faras');
  assert.equal(modal.replacements[0], 'fari');
});

test('morphological spellchecker accepts affixed and compound Esperanto words', () => {
  const validWords = [
    'Esperanto', 'malbonŝance', 'releginda', 'lingvokorektilo',
    'kompreneble', 'samideanoj', 'lernolibro', 'skribtablo', 'amikeco',
  ];
  for (const w of validWords) {
    assert.equal(isValidEsperantoWord(w, undefined, true), true, `Expected "${w}" to be valid`);
  }
  assert.equal(isValidEsperantoWord('esperantxo', undefined, true), false);
});

test('spelling suggestions prioritize missing Esperanto diacritics', () => {
  const sug = suggestCorrections('sajnas');
  assert.ok(sug.includes('ŝajnas'), `Expected "ŝajnas" in ${JSON.stringify(sug)}`);
});

test('grammar rules catch accusative, agreement, copula, and modal errors', async () => {
  const text = 'Mi estas instruiston. Ni vidas la granda domoj. Li amas vi.';
  const res = await checkText(text, { mode: 'on', languageToolUrl: null });
  const ids = new Set(res.diagnostics.map((d) => d.ruleId));
  assert.ok(ids.has('EO_ESTI_ACCUSATIVE'), 'Should catch accusative after estas');
  assert.ok(ids.has('EO_AGREEMENT'), 'Should catch adjective-noun agreement');
  assert.ok(ids.has('EO_MISSING_ACCUSATIVE_PRONOUN'), 'Should catch missing -n on pronoun');
});

test('catches missing accusative on direct object nouns and suggests real Esperanto words for korektil', async () => {
  const text = 'Mi testas la kapablo de la korektil. Ĉu vi vidas eraroj?';
  const res = await checkText(text, { mode: 'auto', languageToolUrl: null });
  const byMatch = new Map(res.diagnostics.map((d) => [d.matchedText, d]));

  assert.equal(byMatch.get('kapablo')?.replacements[0], 'kapablon');
  assert.equal(byMatch.get('eraroj')?.replacements[0], 'erarojn');

  const korektil = byMatch.get('korektil');
  assert.ok(korektil, 'Should flag korektil');
  assert.equal(korektil.replacements[0], 'korektilo');
  assert.ok(!korektil.replacements.includes('korektia'), 'Must not suggest nonsense korektia');
  assert.ok(!korektil.replacements.includes('korektie'), 'Must not suggest nonsense korektie');
});

test('catches missing breve (au/eu), da vs de, reflexive subject, and honors rule filters', async () => {
  const text = 'Sia amiko havas multe de tempo kaj ankau legas.';
  const res = await checkText(text, { mode: 'on', languageToolUrl: null });
  const ids = new Set(res.diagnostics.map((d) => d.ruleId));
  assert.ok(ids.has('EO_REFLEXIVE_SUBJECT'), 'Should flag Sia in subject');
  assert.ok(ids.has('EO_DA_DE'), 'Should flag multe de tempo -> da');
  assert.ok(ids.has('EO_AU_EU_BREVE'), 'Should flag ankau -> ankaŭ');

  const filtered = await checkText(text, {
    mode: 'on',
    languageToolUrl: null,
    rules: { ignoreGrammar: true },
  });
  assert.ok(filtered.diagnostics.every((d) => d.category !== 'grammar'), 'ignoreGrammar should filter grammar rules');
});

test('Stage 2 clause parser catches missing verb, PP-separated accusative, OSV accusative, and Saluton', async () => {
  const text = 'Ĉu ĉi tio funkcias? Jes, ŝajn ĝi funkcia. Saluto al vi. Mi eniras la ĉambro. Mi donos al vi libro. Bazikaj eraroj vi ne trovas.';
  const res = await checkText(text, { mode: 'auto', languageToolUrl: null });
  const matches = res.diagnostics.map((d) => `${d.matchedText}->${d.replacements[0] ?? ''}`);
  assert.ok(matches.some((m) => m.startsWith('funkcia->funkcias')), `Expected funkcia->funkcias in ${JSON.stringify(matches)}`);
  assert.ok(matches.some((m) => m.startsWith('Saluto->Saluton')), `Expected Saluto->Saluton in ${JSON.stringify(matches)}`);
  assert.ok(matches.some((m) => m.startsWith('ĉambro->ĉambron') || m.startsWith('la ĉambro->la ĉambron')), `Expected ĉambro->ĉambron in ${JSON.stringify(matches)}`);
  assert.ok(matches.some((m) => m.startsWith('libro->libron')), `Expected libro->libron in ${JSON.stringify(matches)}`);
  assert.ok(matches.some((m) => m.startsWith('Bazikaj eraroj->Bazikajn erarojn')), `Expected Bazikaj eraroj->Bazikajn erarojn in ${JSON.stringify(matches)}`);
});

test('accepts modern ReVo words like apo and catches infinitive transitive accusative', async () => {
  const modern = await checkText('Ĉu la apo funkcias? Kiam mi tajpas, ĝi iomete atendas.', { mode: 'auto', languageToolUrl: null });
  assert.equal(modern.diagnostics.length, 0, `Unexpected diagnostics for modern Esperanto: ${JSON.stringify(modern.diagnostics)}`);

  const gmail = await checkText('Bonvolu ĉesi paroli kun mi. Mi ne plu volas ricevi viaj mesaĝoj.', { mode: 'auto', languageToolUrl: null });
  const acc = gmail.diagnostics.find((d) => d.matchedText === 'viaj mesaĝoj');
  assert.ok(acc, `Expected viaj mesaĝoj to be flagged in ${JSON.stringify(gmail.diagnostics)}`);
  assert.equal(acc.replacements[0], 'viajn mesaĝojn');

  const uzas = await checkText('Mi testas. Ĉu bone funkcias? Mi uzas la akuzativo.', { mode: 'auto', languageToolUrl: null });
  assert.equal(uzas.diagnostics.length, 1);
  assert.equal(uzas.diagnostics[0].matchedText, 'akuzativo');
  assert.equal(uzas.diagnostics[0].replacements[0], 'akuzativon');

  const kelk = await checkText('Mi havas kelk demandojn.', { mode: 'auto', languageToolUrl: null });
  assert.equal(kelk.diagnostics.length, 1, `Expected kelk to be flagged, got ${JSON.stringify(kelk.diagnostics)}`);
  assert.equal(kelk.diagnostics[0].matchedText, 'kelk');
  assert.equal(kelk.diagnostics[0].replacements[0], 'kelkajn');
});

test('rebuilt keyboard-aware & frequency-ranked engine handles typo-heavy Esperanto cleanly with zero fake words', async () => {
  const text =
    'Ĉu vi vols hepi min? Ĉu vi vidas la akuzativo? Aŭ u vi vidas aliajn erarojn? Mia mistapas, faras alidds aferos. Ho fek, mi penssas ke eeeble we eraris.';
  const res = await checkText(text, { mode: 'auto', languageToolUrl: null });
  const byMatch = new Map(res.diagnostics.map((d) => [d.matchedText, d]));

  assert.equal(byMatch.get('vols')?.replacements[0], 'volas', `vols -> ${JSON.stringify(byMatch.get('vols')?.replacements)}`);
  assert.equal(byMatch.get('hepi')?.replacements[0], 'helpi', `hepi -> ${JSON.stringify(byMatch.get('hepi')?.replacements)}`);
  assert.equal(byMatch.get('akuzativo')?.replacements[0], 'akuzativon');
  assert.equal(byMatch.get('u')?.replacements[0], 'ĉu');
  assert.equal(byMatch.get('Mia')?.replacements[0], 'Mi');
  assert.equal(byMatch.get('mistapas')?.replacements[0], 'mistajpas', `mistapas -> ${JSON.stringify(byMatch.get('mistapas')?.replacements)}`);
  assert.equal(byMatch.get('alidds')?.replacements[0], 'aliajn', `alidds -> ${JSON.stringify(byMatch.get('alidds')?.replacements)}`);
  assert.equal(byMatch.get('aferos')?.replacements[0], 'aferojn', `aferos -> ${JSON.stringify(byMatch.get('aferos')?.replacements)}`);
  assert.equal(byMatch.has('fek'), false, 'Slang "fek" must NOT be flagged');
  assert.equal(byMatch.get('penssas')?.replacements[0], 'pensas', `penssas -> ${JSON.stringify(byMatch.get('penssas')?.replacements)}`);
  assert.equal(byMatch.get('eeeble')?.replacements[0], 'eble', `eeeble -> ${JSON.stringify(byMatch.get('eeeble')?.replacements)}`);
  assert.equal(byMatch.get('we')?.replacements[0], 'ni');

  // Verify no fake invented words ever appear
  for (const d of res.diagnostics) {
    for (const r of d.replacements) {
      assert.ok(!['volso', 'penssaso', 'ĉeeble', 'deeble', 'alidas'].includes(r.toLowerCase()), `Fake word suggested: ${r}`);
    }
  }
});

test('adaptive user typo learner boosts personal typing habits', () => {
  let profile = createEmptyTypoProfile();
  profile = recordUserCorrection(profile, 'tehnologio', 'teknologio');
  profile = recordUserCorrection(profile, 'tehnologio', 'teknologio');
  const sug = suggestCorrections('tehnologio', undefined, 4, { typoProfile: profile });
  assert.equal(sug[0], 'teknologio');
});

test('Section 6 & 7 Esperanto grammar checklist: catches real errors and avoids false positives on valid sentences', async () => {
  const mustFlag = [
    ['Mi vidis la hundo.', 'hundon'],
    ['La libroj estas interesa.', 'interesaj'],
    ['Mi donis la libro.', 'libron'],
    ['Mi demandis al li.', 'demandis lin'],
    ['Mi volas ke vi veni.', 'venu'],
    ['Se mi havus tempon, mi iros.', 'irus'],
    ['La libro kiun mi legis ĝi.', 'legis'],
    ['Belaj domo staras tie.', 'Bela domo'],
    ['Mi bezonas informacioj.', 'informojn'],
    ['Mi ĉeestis al kunveno.', 'ĉeestis kunvenon'],
    ['Li estas sensiva homo.', 'prudenta'],
    ['Mi vidis neniu.', 'neniun'],
    ['Mi estas pli bone ol li.', 'bona'],
  ];

  for (const [sent, expectedFix] of mustFlag) {
    const res = await checkText(sent, { mode: 'on', xSystem: true, includeStyle: true, languageToolUrl: null });
    assert.ok(res.diagnostics.length > 0, `Expected error in "${sent}"`);
    assert.ok(
      res.diagnostics.some((d) => d.replacements.includes(expectedFix)),
      `Expected "${expectedFix}" for "${sent}", got ${JSON.stringify(res.diagnostics.map((d) => ({ r: d.ruleId, m: d.matchedText, s: d.replacements })))}`,
    );
  }

  const mustBeClean = [
    'Mi estas laca kaj ŝi estas laca.',
    'Mi ankaŭ ne vidis lin.',
    'Mi vidis neniun.',
    'Mi ŝatas tion.',
    'Mi ŝatas tiun.',
    'Mi estas pli bona ol li.',
    'Estas bone ke vi venis.',
    'Mi laboras ekde kvin jaroj.',
    'Mi laboras dum kvin jaroj.',
    'Mi parolas kun li pri tio.',
    'La leginta knabo kaj la skribata letero atendas la venontajn tagojn.',
    'Ĉiu homo scias tion. Ĉiuj venis. Mi komprenas ĉion. Mi konas ĉiun.',
  ];

  for (const sent of mustBeClean) {
    const res = await checkText(sent, { mode: 'on', xSystem: true, includeStyle: true, languageToolUrl: null });
    assert.equal(
      res.diagnostics.length,
      0,
      `False positive on valid Esperanto "${sent}": ${JSON.stringify(res.diagnostics.map((d) => ({ r: d.ruleId, m: d.matchedText, s: d.replacements })))}`,
    );
  }
});

test('Suite A (Known Errors): catches new Batch 1-3 & original rules accurately', async () => {
  const errorCases = [
    ['Mi lavas sin.', 'min'],
    ['Li fariĝis instruiston.', 'instruisto'],
    ['Mi serĉas por mia libro.', 'serĉas'],
    ['Mi atendas por vi.', 'atendas'],
    ['Mi aŭskultas al muziko.', 'aŭskultas'],
    ['Tio faras sencon.', 'havas sencon'],
    ['Mi prenos duŝon.', 'duŝos sin'],
    ['Bona mateno!', 'Bonan matenon'],
    ['Por mi iras al la urbo, mi bezonas tempon.', 'Por ke mi iru'],
    ['Mi demandas ke ĉu li venos.', 'ĉu'],
    ['Mi estas manĝi.', 'manĝas'],
    ['Hieraŭ mi iras al la urbo.', 'iris'],
    ['Morgaŭ mi iris al la urbo.', 'iros'],
    ['La libro estas leganta.', 'legata'],
    ['La laboro estas faronta.', 'farota'],
    ['Ĉiu homoj estas bonaj.', 'Ĉiuj'],
    ['Ĉiuj homo devas lerni.', 'Ĉiu'],
    ['Mi konas ke li venos.', 'scias'],
    ['mi amas Esperanton.', 'Mi'],
    ['Ĉu vi venos morgaŭ ?', 'ŭ?'],
    ['Ĉu vi venos morgaŭ.', '?'],
    ['Mi shatas manghi.', 'ŝatas'],
    ['La parkumo estas plena.', 'parkejo'],
    ['Mi ĉeestis al grava kunveno hieraŭ.', 'ĉeestis gravan kunvenon'],
  ];

  for (const [sent, expectedFix] of errorCases) {
    const res = await checkText(sent, { mode: 'on', xSystem: true, includeStyle: true, languageToolUrl: null });
    assert.ok(
      res.diagnostics.some((d) => d.replacements.includes(expectedFix)),
      `Expected "${expectedFix}" for "${sent}", got ${JSON.stringify(res.diagnostics.map((d) => ({ r: d.ruleId, m: d.matchedText, s: d.replacements })))}`,
    );
  }
});

test('Suite B (Clean Sentences): accepts valid Esperanto including kodi/kodumi and unusual word order without false positives', async () => {
  const cleanSentences = [
    'Mi ŝatas kodi kaj kodumi en Esperanto.',
    'Mi dependas de vi.',
    'Mi partoprenas en la kongreso.',
    'Mi interesiĝas pri Esperanto.',
    'Mi diskutis pri la problemo kun li.',
    'La letero estis skribita de mi.',
    'La venonta kongreso okazos morgaŭ.',
    'La homo kiu parolas estas mia amiko.',
    'La homo parolanta estas mia amiko.',
    'Esperanto-USA organizas la kunvenon.',
    'Mi esperas ke li venos.',
    'La afero pri kiu ni diskutis hieraŭ estis multe pli komplika ol mi origine pensis.',
  ];

  for (const sent of cleanSentences) {
    const res = await checkText(sent, { mode: 'on', xSystem: true, includeStyle: true, languageToolUrl: null });
    assert.equal(
      res.diagnostics.length,
      0,
      `False positive on valid sentence "${sent}": ${JSON.stringify(res.diagnostics.map((d) => ({ r: d.ruleId, m: d.matchedText, s: d.replacements })))}`,
    );
  }
});
