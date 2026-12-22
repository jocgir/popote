// The UI catalogs, all languages at once, for the tests (the page itself loads only the language it shows).
// The server's are in server/i18n.ts.
import fr from '../locales/ui/fr.json' with { type: 'json' };
import en from '../locales/ui/en.json' with { type: 'json' };
import es from '../locales/ui/es.json' with { type: 'json' };
import pt from '../locales/ui/pt.json' with { type: 'json' };
import de from '../locales/ui/de.json' with { type: 'json' };
import it from '../locales/ui/it.json' with { type: 'json' };
import zh from '../locales/ui/zh.json' with { type: 'json' };
import ja from '../locales/ui/ja.json' with { type: 'json' };
import ru from '../locales/ui/ru.json' with { type: 'json' };
import ko from '../locales/ui/ko.json' with { type: 'json' };
import hi from '../locales/ui/hi.json' with { type: 'json' };
import ht from '../locales/ui/ht.json' with { type: 'json' };
import { createI18n, type Lang, type Params } from 'descaps-common/i18n';

export type UiKey = keyof typeof fr;
export const UI_CATALOGS = { fr, en, es, pt, de, it, zh, ja, ru, ko, hi, ht };
const ui = createI18n<UiKey>(UI_CATALOGS);
/** The UI's tx() for a language. */
export const uiText =
  (lang: Lang) =>
  (key: UiKey, params?: Params): string =>
    ui.t(lang, key, params);
