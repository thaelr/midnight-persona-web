import React from 'react';
import {homeChooserCopy, homeCopy, homeLocales, type HomeLocale} from '../homeCopy';

export function HomeIntro({locale, chooser}: {locale: HomeLocale; chooser: boolean}) {
  return <header className="home-intro">
    <h1 className="welcome-name">
      <img className="welcome-name-inner" src="/assets/midnight-persona.svg" alt="Midnight Persona" width="1500" height="168"/>
    </h1>
    <p>{(chooser ? homeChooserCopy : homeCopy)[locale].description}</p>
  </header>;
}

export function HomeLinks({locale, activePath}: {locale: HomeLocale; activePath: string}) {
  const copy = homeCopy[locale];
  return <div className="home-links">
    <nav aria-label={copy.languageLabel}>
      {homeLocales.map(language => {
        const path = '/' + language + '/';
        return <a key={language} href={path} hrefLang={language} lang={language}
          aria-current={activePath === path ? 'page' : undefined}>{homeCopy[language].name}</a>;
      })}
    </nav>
    <a href={copy.aboutPath}>{copy.about}</a>
  </div>;
}

/** The public entry remains readable and navigable while the application starts, and without JS. */
export function StaticHome({locale, activePath}: {locale: HomeLocale; activePath: string}) {
  return <main className="welcome home-static">
    <div className="welcome-stage">
      <div className="welcome-step invitation">
        <HomeIntro locale={locale} chooser={activePath === '/'}/>
        <HomeLinks locale={locale} activePath={activePath}/>
        <noscript><p>{homeCopy[locale].enableJs}</p></noscript>
      </div>
    </div>
  </main>;
}
