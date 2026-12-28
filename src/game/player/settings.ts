import { element } from '../element';
import { setAttribute } from './icons';

export interface SettingsTab {
  readonly name: string;
  readonly content: readonly HTMLElement[];
  /** Called when the tab comes into view and when it goes. */
  readonly onVisible?: (isVisible: boolean) => void;
}

/** The settings over the player, one tab at a time. */
export class Settings {
  readonly element = element('aside', { className: 'settings', hidden: true, ariaLabel: 'Settings' });
  readonly #tabs: readonly { readonly tab: SettingsTab; readonly button: HTMLButtonElement; readonly panel: HTMLElement }[];
  #open = 0;

  constructor(tabs: readonly SettingsTab[]) {
    this.#tabs = tabs.map((tab, i) => {
      const id = `settings-${tab.name.toLowerCase()}`;
      const button = element('button', { type: 'button', id: `${id}-tab`, role: 'tab' }, tab.name);
      button.setAttribute('aria-controls', id);
      button.addEventListener('click', () => this.#choose(i));
      const panel = element('div', { id, role: 'tabpanel', hidden: true }, ...tab.content);
      panel.setAttribute('aria-labelledby', button.id);
      return { tab, button, panel };
    });
    const list = element('div', { className: 'tabs', role: 'tablist', ariaLabel: 'Settings' }, ...this.#tabs.map(({ button }) => button));
    list.addEventListener('keydown', (event) => {
      const count = this.#tabs.length;
      const next = { ArrowLeft: this.#open + count - 1, ArrowRight: this.#open + 1, Home: 0, End: count - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      event.stopPropagation(); // the arrows move the storm elsewhere
      this.#choose(next % count);
      this.#tabs[this.#open]?.button.focus();
    });
    this.element.append(list, ...this.#tabs.map(({ panel }) => panel));
    this.#choose(0);
  }

  get visible(): boolean {
    return !this.element.hidden;
  }
  set visible(visible: boolean) {
    if (visible === this.visible) return;
    this.element.hidden = !visible;
    this.#tabs[this.#open]?.tab.onVisible?.(visible);
  }

  open(name: string): void {
    this.#choose(this.#tabs.findIndex(({ tab }) => tab.name === name));
    this.visible = true;
  }

  #choose(next: number): void {
    if (this.visible) this.#tabs[this.#open]?.tab.onVisible?.(false);
    this.#open = next;
    for (const [i, { button, panel }] of this.#tabs.entries()) {
      setAttribute(button, 'aria-selected', String(i === next));
      button.tabIndex = i === next ? 0 : -1;
      panel.hidden = i !== next;
    }
    if (this.visible) this.#tabs[next]?.tab.onVisible?.(true);
  }
}
