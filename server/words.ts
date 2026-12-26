// Words that may not appear in a clan's name or tag. Compared after look-alikes are folded together (tagNorm), so
// "5h1t" and "S H I T" count too. The short list matches whole words only, because the letters turn up inside harmless words.
// A report button and the admin console deal with whatever gets past this.
import { tagNorm } from '../src/record';

const fold = (s: string) => tagNorm(s).replace(/4/g, 'a').replace(/3/g, 'e').replace(/7/g, 't');
const ANYWHERE = ['fuck', 'shit', 'cunt', 'nigger', 'nigga', 'faggot', 'wank', 'bitch', 'whore', 'slut', 'pussy', 'penis', 'vagina', 'paedo', 'pedophile', 'rapist', 'raping', 'hitler', 'nazi', 'swastika', 'holocaust', 'kkk', 'jihad', 'isis', 'spastic', 'retard', 'tranny', 'bollock', 'dickhead', 'arsehole', 'asshole', 'bastard', 'molest', 'childporn', 'porn', 'suicide', 'killyourself'].map(fold);
const WHOLE = ['ass', 'arse', 'cock', 'dick', 'twat', 'tit', 'tits', 'cum', 'fag', 'fags', 'gook', 'kike', 'paki', 'coon', 'chink', 'spic', 'rape', 'sex', 'anal', 'kys', 'ss', 'nig', 'cnt', 'fuk', 'fck', 'fuc', 'sht', 'wog', 'jap', 'hoe'].map(fold);
const FINE = ['scunthorpe', 'swank', 'crisis', 'therapist', 'draping', 'scraping'].map(fold); // real words that hold a blocked one
export function rude(s: string): boolean {
  let n = fold(s); for (const f of FINE) n = n.split(f).join(' ');
  return ANYWHERE.some(w => n.includes(w)) || [n, ...s.split(/[^A-Za-z0-9]+/).map(fold)].some(w => WHOLE.includes(w));
}
