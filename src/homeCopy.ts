export const homeOrigin = 'https://midnightpersona.app';
export const homeLocales = ['en', 'ru', 'ar'] as const;
export type HomeLocale = typeof homeLocales[number];

export const homeChooserCopy = {
  en: {title: 'Choose your language | Midnight Persona', description: 'Choose a language for Midnight Persona.'},
  ru: {title: 'Выбор языка | Midnight Persona', description: 'Выбери язык для Midnight Persona.'},
  ar: {title: 'اختر لغتك | Midnight Persona', description: 'اختر لغة استخدام Midnight Persona.'},
};

export const homeCopy = {
  en: {
    name: 'English',
    title: 'Midnight Persona | Interactive stories with AI characters',
    description: 'Choose a fictional AI character and shape your story through conversation. Midnight Persona is for adults aged 18 and over.',
    languageLabel: 'Language',
    about: 'About the project',
    aboutPath: '/about',
    enableJs: 'Enable JavaScript to start a conversation.',
  },
  ru: {
    name: 'Русский',
    title: 'Midnight Persona | Интерактивные истории с ИИ-персонажами',
    description: 'Выбери вымышленного ИИ-персонажа и решай в диалоге, как будет развиваться ваша история. Midnight Persona предназначен для тех, кому уже есть 18 лет.',
    languageLabel: 'Язык',
    about: 'О проекте',
    aboutPath: '/about/ru',
    enableJs: 'Чтобы начать диалог, включи JavaScript.',
  },
  ar: {
    name: 'العربية',
    title: 'Midnight Persona | قصص تفاعلية مع شخصيات الذكاء الاصطناعي',
    description: 'اختر شخصية خيالية تعمل بالذكاء الاصطناعي وحدّد مسار قصتك من خلال الحوار معها. Midnight Persona مخصّص لمن بلغوا 18 عامًا.',
    languageLabel: 'اللغة',
    about: 'عن المشروع',
    aboutPath: '/about/ar',
    enableJs: 'للبدء بمحادثة، فعّل JavaScript.',
  },
};
