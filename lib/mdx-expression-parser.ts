import { Parser } from 'acorn';
import jsx from 'acorn-jsx';

export const expressionParser = Parser.extend(jsx());
