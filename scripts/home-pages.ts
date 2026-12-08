import {readFileSync} from 'node:fs';
import {relative} from 'node:path';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {Plugin} from 'vite';
import {StaticHome} from '../src/components/PublicHome';
import {homeChooserCopy, homeCopy, homeLocales, homeOrigin, type HomeLocale} from '../src/homeCopy';

export const appEntries = ['index.html', ...homeLocales.map(locale => locale + '/index.html'), 'terms.html', 'privacy.html'];
const localizedEntries = new Map(homeLocales.map(locale => [locale + '/index.html', locale]));

function homeHead(locale: HomeLocale, path: string) {
  const copy = (path === '/' ? homeChooserCopy : homeCopy)[locale];
  return [
    renderToStaticMarkup(createElement('title', null, copy.title)),
    renderToStaticMarkup(createElement('meta', {name: 'description', content: copy.description})),
    `<link rel="canonical" href="${homeOrigin}${path}">`,
    ...homeLocales.map(language => `<link rel="alternate" hreflang="${language}" href="${homeOrigin}/${language}/">`),
    `<link rel="alternate" hreflang="x-default" href="${homeOrigin}/">`,
  ].join('\n');
}

export function publicHomePages(root: string): Plugin {
  return {
    name: 'public-home-pages',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        const entry = relative(root, context.filename).replaceAll('\\', '/');
        if (!appEntries.includes(entry)) return html;
        const template = entry === 'index.html' ? html : readFileSync(root + '/index.html', 'utf8');
        const language = localizedEntries.get(entry);
        // Vite also serves the root entry for extensionless application routes in development.
        const requestPath = context.originalUrl?.split('?')[0];
        const isRoot = entry === 'index.html' && (!requestPath || requestPath === '/' || requestPath === '/index.html');
        if (!language && !isRoot) {
          return template.replace('<!-- entry-background -->', '')
            .replace('<!-- entry-head -->', '<title>Midnight Persona</title>').replace('<!-- entry-content -->', '');
        }
        const locale = language ?? 'en';
        const path = language ? '/' + language + '/' : '/';
        return template
          .replace('<html lang="en">', `<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`)
          .replace('<!-- entry-background -->', '<style>html{background:#09070D}</style>')
          .replace('<!-- entry-head -->', homeHead(locale, path))
          .replace('<!-- entry-content -->', '<noscript>' +
            renderToStaticMarkup(createElement(StaticHome, {locale, activePath: path})) + '</noscript>');
      },
    },
  };
}
