import type {WebCharacter} from './types';
import {safeUrl} from './config';

/** Published Midnight Persona gallery. The catalogue overlay lives on the main shot. */
const galleryBase='https://wkwxefckzwdlfrariqqn.supabase.co/storage/v1/object/public/menu_gallery/';
const mainPhoto:Record<number,string>={1:'Vivian_web_main.webp',2:'Yuffie_web_main.webp',3:'Eva_web_main.webp',4:'Nicole_web_main.webp'};
const characterPhoto:Record<number,string>={1:'Vivian_web_character.webp',2:'Yuffie_web_character.webp',3:'Eva_web_character.webp',4:'Nicole_web_character.webp'};

/** Catalogue card portrait: the main shot, falling back to the API image. */
export const catalogPhoto=(c:WebCharacter)=>mainPhoto[c.character_i]?galleryBase+mainPhoto[c.character_i]:c.image_url;

/** Profile gallery: the catalogue main first, the clean character shot second. */
export const profileGallery=(c:WebCharacter):string[]=>mainPhoto[c.character_i]&&characterPhoto[c.character_i]
 ?[galleryBase+mainPhoto[c.character_i],galleryBase+characterPhoto[c.character_i]]
 :[...new Set([c.image_url,...(c.gallery_photos??[]),c.gallery_photo_url,c.menu_photo_url].filter((url):url is string=>Boolean(url&&safeUrl(url))))];
