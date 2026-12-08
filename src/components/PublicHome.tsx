import React from 'react';
import {homeChooserCopy, homeCopy, homeLocales, type HomeLocale} from '../homeCopy';

function HomeIntro({locale, chooser}: {locale: HomeLocale; chooser: boolean}) {
  return <header className="home-intro">
    <h1 className="welcome-name">
      <img className="welcome-name-inner" src="/assets/midnight-persona.svg" alt="Midnight Persona" width="1500" height="168"/>
    </h1>
    <p>{(chooser ? homeChooserCopy : homeCopy)[locale].description}</p>
  </header>;
}

function HomeLinks({locale, activePath}: {locale: HomeLocale; activePath: string}) {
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

/** Public home content rendered at build time for visitors with scripting disabled. */
export function StaticHome({locale, activePath}: {locale: HomeLocale; activePath: string}) {
  return <main className="welcome home-static">
    <div className="welcome-stage">
      <div className="welcome-step invitation">
        <HomeIntro locale={locale} chooser={activePath === '/'}/>
        <HomeLinks locale={locale} activePath={activePath}/>
        <p>{homeCopy[locale].enableJs}</p>
      </div>
    </div>
  </main>;
}
