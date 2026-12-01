'use strict';

// WalletConnect v1 consumes namespace functions from CommonJS.
const queryString = require('query-string-modern').default;
exports.parse = queryString.parse;
exports.stringify = queryString.stringify;
