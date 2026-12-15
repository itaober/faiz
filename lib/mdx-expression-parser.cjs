// Use the same CommonJS entry as acorn-jsx so the editor ships one copy of Acorn.
const { Parser } = require('acorn');
const jsx = require('acorn-jsx');

exports.expressionParser = Parser.extend(jsx());
