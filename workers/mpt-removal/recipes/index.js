// MPC-11668: the registered recipes, keyed by id. Add a broker by adding a file here; validateRecipe() runs over all of them in CI.
import { spokeo } from './spokeo.js';
import { whitepages } from './whitepages.js';
import { beenverified } from './beenverified.js';

export const RECIPES = Object.freeze({ spokeo, whitepages, beenverified });
