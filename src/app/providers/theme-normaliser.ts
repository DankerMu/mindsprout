// next-themes 0.4.6 applies whatever string it finds under its storage key as a class on <html>
// ("purple" becomes a class; "not a theme" throws InvalidCharacterError in the provider). This
// script runs in the root layout's <head>, before the library's own inline script and before
// hydration, and removes any value that is none of the three choices, so the library falls back
// to its default, 跟随系统 (spec theme "An unknown stored choice follows the system"). The catch
// swallows a SecurityError from blocked storage; the provider then follows the system.

/** The library's default key, stated once so the provider and this script agree. */
export const THEME_STORAGE_KEY = 'theme';

const CHOICES = ['light', 'dark', 'system'];

export const THEME_NORMALISER_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)},v=localStorage.getItem(k);if(v!==null&&${JSON.stringify(CHOICES)}.indexOf(v)<0)localStorage.removeItem(k)}catch(e){}})()`;
