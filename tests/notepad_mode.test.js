import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const editorSrc = readFileSync('editor.js', 'utf8');
const distEditorSrc = readFileSync('dist/editor.js', 'utf8');
const cssSrc = readFileSync('studio.css', 'utf8');
const distCssSrc = readFileSync('dist/studio.css', 'utf8');

test('Classic Notepad Mode is disabled by default and reversible', () => {
  assert.match(editorSrc, /let\s+notepadMode\s*=\s*false;/);
  assert.match(editorSrc, /function\s+applyNotepadMode\(on\)/);
  assert.match(editorSrc, /const\s+toggleNotepadMode\s*=\s*\(\)\s*=>\s*applyNotepadMode\(!notepadMode\);/);
  assert.match(editorSrc, /window\.isNotepadMode\s*=\s*\(\)\s*=>\s*notepadMode;/);
});

test('Shortcut Ctrl+Alt+N is registered in command palette and guarded for input fields', () => {
  assert.match(editorSrc, /\["Toggle Classic Notepad Mode",\s*"Ctrl\+Alt\+N",\s*toggleNotepadMode\]/);
  assert.match(editorSrc, /!e\.altKey\s*\|\|\s*e\.shiftKey\s*\|\|\s*e\.key\.toLowerCase\(\)\s*!==\s*"n"/);
  assert.match(editorSrc, /inField\s*&&\s*!inEditor/);
});

test('Syntax highlighting and existing Monaco instance are preserved', () => {
  assert.match(editorSrc, /monaco\.editor\.defineTheme\("wb-notepad",\s*notepadTheme\(\)\)/);
  assert.match(editorSrc, /monaco\.editor\.setTheme\("wb"\)/);
  assert.match(editorSrc, /rule\("comment"/);
  assert.match(editorSrc, /rule\("keyword"/);
  assert.match(editorSrc, /rule\("string"/);
  assert.match(editorSrc, /ed\.updateOptions\(opts\)/);
  assert.match(editorSrc, /ed\.updateOptions\(restore\)/);
  // Must not recreate or dispose Monaco editor on toggle.
  const block = editorSrc.slice(editorSrc.indexOf('function applyNotepadMode'), editorSrc.indexOf('toggleNotepadMode'));
  assert.doesNotMatch(block, /monaco\.editor\.create\(/);
  assert.doesNotMatch(block, /\.dispose\(/);
});

test('CSS is strictly scoped to .editor-container.wb-notepad-mode', () => {
  assert.match(cssSrc, /\.editor-container\.wb-notepad-mode\{/);
  assert.match(cssSrc, /\.editor-container\.wb-notepad-mode\s+\.monaco-editor/);
  assert.doesNotMatch(cssSrc, /body\.wb-notepad-mode/);
});

test('dist/editor.js and dist/studio.css match source files', () => {
  assert.equal(distEditorSrc, editorSrc);
  assert.equal(distCssSrc, cssSrc);
});
