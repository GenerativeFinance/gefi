// WalletConnect v1's browser entry imports these named functions.
import queryString from 'query-string-modern';

export const parse = queryString.parse;
export const stringify = queryString.stringify;
export default queryString;
