/**
 * Korektilo — Google Docs Add-on (Apps Script)
 * Adds a "Korektilo" menu and sleek Esperanto proofreading sidebar directly inside Google Docs.
 */

function onInstall(e) {
  onOpen(e);
}

function onOpen(e) {
  DocumentApp.getUi()
    .createAddonMenu()
    .addItem('Kontroli dokumenton', 'showKorektiloSidebar')
    .addToUi();
}

function showKorektiloSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('Sidebar')
    .setTitle('Korektilo')
    .setWidth(320);
  DocumentApp.getUi().showSidebar(html);
}

/**
 * Returns non-empty paragraphs with their index so the sidebar can check them locally
 * against the user's running Korektilo Desktop engine (http://127.0.0.1:8010/v2/check).
 */
function getDocumentParagraphs() {
  var body = DocumentApp.getActiveDocument().getBody();
  var paragraphs = body.getParagraphs();
  var out = [];
  for (var i = 0; i < paragraphs.length; i++) {
    var text = paragraphs[i].getText();
    if (text && text.trim().length > 0) {
      out.push({ index: i, text: text });
    }
  }
  return out;
}

/**
 * Replaces an exact span inside paragraph `index` directly in Google Docs.
 */
function applyCorrectionInDoc(paragraphIndex, offset, length, expectedText, replacement) {
  var body = DocumentApp.getActiveDocument().getBody();
  var paragraphs = body.getParagraphs();
  if (paragraphIndex < 0 || paragraphIndex >= paragraphs.length) return false;

  var p = paragraphs[paragraphIndex];
  var textEl = p.editAsText();
  var full = textEl.getText();
  if (full.slice(offset, offset + length) !== expectedText) {
    return false;
  }
  textEl.deleteText(offset, offset + length - 1);
  textEl.insertText(offset, replacement);
  return true;
}
