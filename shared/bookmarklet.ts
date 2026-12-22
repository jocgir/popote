// The « Send to Popote » bookmarklet (its help: src/ui/sendhelp.ts), kept apart so the tests can run it
// (test/bookmarklet.test.ts). The page it opens puts what it sent aside, and the server reads it: server/extract.ts
// (sentRecipe) a recipe, server/links.ts (sentLinks) links.

/**
 * The « Send to Popote » bookmarklet, run on another site's page as the person's browser shows it, whether or not the
 * site answers Popote's server. What it sends goes in the #fragment, kept under 60,000 characters there, so every
 * browser opens it (Safari on iPad included).
 *
 * On a recipe page (one schema.org Recipe): Popote's #send with that Recipe, the page's language, site name, title and
 * image and, when the Recipe has no ingredients or no steps, the page's text (« ## heading », list items and
 * paragraphs, one a line).
 *
 * On any other page: Popote's #bulk with its headings and links, one a line (« # heading », « address text »), what it
 * loaded as they scrolled included, without the site's menus and footer. The bookmarklets saved before recipes were
 * sent do only this, everywhere: #bulk&page=…&lines=… must keep working.
 */
export const bookmarklet = (origin: string): string =>
  'javascript:' +
  [
    String.raw`(()=>{let o=[],d,s=new Set,p=location.href.split('#')[0],r=[],E=encodeURIComponent;`,
    String.raw`const Q=q=>[...document.querySelectorAll(q)],T=(e,n)=>(e.textContent||'').replace(/\s+/g,' ').trim().slice(0,n),`,
    String.raw`M=n=>{const e=Q('meta[property="og:'+n+'"]')[0];return e&&e.content||''},`,
    String.raw`out=e=>e.closest('nav,footer,body>header,[role=navigation],[role=banner],[role=contentinfo]'),`,
    String.raw`F=(x,n)=>{if(!x||typeof x!='object'||n>6)return;if(Array.isArray(x)){x.forEach(v=>F(v,n+1));return}`,
    String.raw`if([].concat(x['@type']).some(t=>/^recipe$/i.test(t))){r.push(x);return}for(const k of['@graph','mainEntity','mainEntityOfPage'])F(x[k],n+1)};`,
    String.raw`for(const e of Q('script[type="application/ld+json"]'))try{F(JSON.parse(e.textContent),0)}catch(_){}`,
    String.raw`if(new Set(r.map(x=>x.name)).size==1){const l={},x={ld:l,lang:document.documentElement.lang,site:M('site_name'),title:M('title'),image:M('image')};`,
    String.raw`for(const k of['name','image','description','author','recipeYield','prepTime','cookTime','totalTime','recipeIngredient','ingredients','recipeInstructions','recipeCategory','recipeCuisine','inLanguage'])l[k]=r[0][k];`,
    String.raw`if(!String(l.recipeIngredient||l.ingredients||'')||!String(l.recipeInstructions||''))x.text=Q('h1,h2,h3,h4,h5,h6,li,p').filter(e=>!out(e)&&!e.querySelector('li')&&!(e.parentElement&&e.parentElement.closest('li')))`,
    String.raw`.map(e=>(e.tagName[0]=='H'?'#'.repeat(e.tagName[1])+' ':'')+T(e,1000)).filter(t=>/[^# ]/.test(t));`,
    String.raw`while((d=E(JSON.stringify(x))).length>60000){if(x.text&&x.text.length)x.text.pop();else if(l.description)l.description='';else if(l.recipeInstructions)l.recipeInstructions='';else break}`,
    `location.href=${JSON.stringify(origin + '/#send&page=')}+E(p)+'&recipe='+d;return}`,
    String.raw`for(const e of Q('h1,h2,h3,h4,a[href]')){const t=T(e,150);`,
    String.raw`if(e.tagName!='A'){if(t){if(/^# /.test(o[o.length-1]||''))o.pop();o.push('# '+t)}continue}`,
    String.raw`if(out(e))continue;`,
    String.raw`const u=e.href.split('#')[0];if(!/^https?:/.test(u)||u==p)continue;const l=u+' '+t;if(!s.has(l)){s.add(l);o.push(l)}}`,
    String.raw`while((d=E(o.join('\n'))).length>60000)o.pop();`,
    `location.href=${JSON.stringify(origin + '/#bulk&page=')}+E(p)+'&lines='+d})()`,
  ].join('');
