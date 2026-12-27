// Hotkey test: keys a Node mod hears while the player plays with the overlay closed (ui.hotkey,
// REDnode 0.104.0, #77). "Say hello" reaches the game too; "Count" is kept from the game. Press
// them with the overlay closed (F10 until it is hidden or passive): the window counts each press.
// With the overlay open, the keys go to the overlay and nothing is counted. The Mod Manager
// (Hotkey test's details) shows both keys and changes them.

import { ui } from 'rednode';

const counts = { hello: 0, count: 0 };
const helloLine = ui.text('Say hello: waiting for REDnode…');
const countLine = ui.text('Count: waiting for REDnode…');
const last = ui.text('No press yet', { tone: 'dim' });

const hello = ui.hotkey('hello', { name: 'Say hello', default: 'Ctrl+Shift+H' });
const count = ui.hotkey('count', { name: 'Count', default: 'F7', keep: true });

const show = () => {
  helloLine.set({ text: `Say hello (${hello.key ?? `no key: ${hello.problem}`}): ${counts.hello} presses, the game gets it too` });
  countLine.set({ text: `Count (${count.key ?? `no key: ${count.problem}`}): ${counts.count} presses, kept from the game` });
};

hello.on('down', () => {
  counts.hello += 1;
  last.set({ text: `Say hello pressed at ${new Date().toLocaleTimeString()}` });
  console.log(`Say hello pressed (${counts.hello})`);
  show();
});
count.on('down', () => {
  counts.count += 1;
  last.set({ text: `Count pressed at ${new Date().toLocaleTimeString()}` });
  console.log(`Count pressed (${counts.count})`);
  show();
});
hello.onChange(show);
count.onChange(show);
Promise.all([hello.ready, count.ready]).then(() => {
  console.log(`Keys: Say hello ${hello.key ?? `none (${hello.problem})`}, Count ${count.key ?? `none (${count.problem})`}`);
  show();
});

ui.window({
  title: 'Hotkey test',
  anchor: 'right',
  x: -40,
  y: 120,
  width: 440,
  height: 230,
  children: [
    ui.heading('Keys heard with the overlay closed'),
    helloLine,
    countLine,
    last,
    ui.text('Change the keys in the Mod Manager: Hotkey test, its details.', { tone: 'dim' }),
  ],
});
