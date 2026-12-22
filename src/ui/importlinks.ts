// The links to the imports of many recipes (#bulk, #import): on the new recipe's page, and on the home page while it is
// empty.
import { h } from './lang.ts';

export const importLinks = (): string => `<a href="#bulk">${h('bulk.link')}</a> · <a href="#import">${h('keeper.link')}</a>`;
