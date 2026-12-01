// What the UI Workbench's and the Mod Editor's editors need from CodeMirror 6 and acorn, bundled
// by build-editor.mjs into each app's vendor/editor.js (one ES module, no other files).
export { EditorView, basicSetup } from 'codemirror';
export { EditorState, Compartment } from '@codemirror/state';
export { keymap, hoverTooltip } from '@codemirror/view';
export { indentWithTab } from '@codemirror/commands';
export { html } from '@codemirror/lang-html';
export { javascript } from '@codemirror/lang-javascript';
export { css } from '@codemirror/lang-css';
export { linter, lintGutter, setDiagnostics } from '@codemirror/lint';
export { autocompletion, startCompletion, currentCompletions, completionStatus } from '@codemirror/autocomplete';
export { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
export { tags } from '@lezer/highlight';
export { parse as parseScript } from 'acorn';
