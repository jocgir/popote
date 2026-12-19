// The server's sentences: refusals, from the JSON catalogs in locales/server/ (ICU MessageFormat), through
// descaps-common's i18n runtime. Code carries a key and params; French defines the keys and fills any gap.
import { createI18n } from 'descaps-common/i18n';
import fr from '../locales/server/fr.json' with { type: 'json' };
import en from '../locales/server/en.json' with { type: 'json' };
import es from '../locales/server/es.json' with { type: 'json' };
import pt from '../locales/server/pt.json' with { type: 'json' };
import de from '../locales/server/de.json' with { type: 'json' };
import it from '../locales/server/it.json' with { type: 'json' };
import zh from '../locales/server/zh.json' with { type: 'json' };
import ja from '../locales/server/ja.json' with { type: 'json' };
import ru from '../locales/server/ru.json' with { type: 'json' };
import ko from '../locales/server/ko.json' with { type: 'json' };
import hi from '../locales/server/hi.json' with { type: 'json' };
import ht from '../locales/server/ht.json' with { type: 'json' };

export type MessageKey = keyof typeof fr;
export type { Params } from 'descaps-common/i18n';
export const CATALOGS = { fr, en, es, pt, de, it, zh, ja, ru, ko, hi, ht };
/** The text of a key in a language: t(lang, key, params). */
export const { t } = createI18n<MessageKey>(CATALOGS);
