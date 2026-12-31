/* The page's few parts. Text is only ever set as text, never as markup. */

type Tone = 'watch' | 'bad';

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

export const title = (text: string) => make('h1', '', text);
export const p = (text: string) => make('p', '', text);

/** Empty, it is hidden until something is written in it. */
export function note(tone: Tone, text = ''): HTMLElement {
  const element = make('p', `note ${tone}`, text);
  element.setAttribute('role', tone === 'bad' ? 'alert' : 'note');
  element.hidden = !text;
  return element;
}

export function facts(rows: readonly { label: string; value: string }[]): HTMLElement {
  const list = make('dl');
  for (const { label, value } of rows) {
    const row = make('div');
    row.append(make('dt', '', label), make('dd', '', value));
    list.append(row);
  }
  return list;
}

export function button(text: string, look: 'main' | 'plain', press: () => unknown): HTMLButtonElement {
  const element = make('button', look, text);
  element.type = 'button';
  element.addEventListener('click', () => void press());
  return element;
}

export function card(...parts: HTMLElement[]): HTMLElement {
  const element = make('div', 'card');
  element.append(...parts);
  return element;
}

export function show(body: HTMLElement, buttons: HTMLElement[] = []): void {
  const foot = make('div', 'foot');
  foot.append(...buttons);
  document.querySelector('main')!.replaceChildren(body, ...(buttons.length ? [foot] : []));
}
