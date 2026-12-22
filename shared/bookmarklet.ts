// The « Send to Popote » bookmarklet of a bulk import (#bulk, src/ui/bulk.ts), kept apart so the tests can run it
// (test/bookmarklet.test.ts). The page it opens puts what it sent aside, and server/links.ts (sentLinks) reads it.

/**
 * The « Send to Popote » bookmarklet, run on another site's page as the person's browser shows it (what it loaded as
 * they scrolled included): its headings and links, one a line (« # heading », « address text », as server/links.ts
 * reads them), without the site's menus and footer, then Popote's #bulk with them in the #fragment. Kept under 60,000
 * characters there, so every browser opens it (Safari on iPad included).
 */
export const bookmarklet = (origin: string): string => 'javascript:' + [
  String.raw`(()=>{let o=[],d,s=new Set,p=location.href.split('#')[0];`,
  String.raw`for(const e of document.querySelectorAll('h1,h2,h3,h4,a[href]')){const t=(e.textContent||'').replace(/\s+/g,' ').trim().slice(0,150);`,
  String.raw`if(e.tagName!='A'){if(t){if(/^# /.test(o[o.length-1]||''))o.pop();o.push('# '+t)}continue}`,
  String.raw`if(e.closest('nav,footer,body>header,[role=navigation],[role=banner],[role=contentinfo]'))continue;`,
  String.raw`const u=e.href.split('#')[0];if(!/^https?:/.test(u)||u==p)continue;const l=u+' '+t;if(!s.has(l)){s.add(l);o.push(l)}}`,
  String.raw`while((d=encodeURIComponent(o.join('\n'))).length>60000)o.pop();`,
  `location.href=${JSON.stringify(origin + '/#bulk&page=')}+encodeURIComponent(p)+'&lines='+d})()`
].join('');
