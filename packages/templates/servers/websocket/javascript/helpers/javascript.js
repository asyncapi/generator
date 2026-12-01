/**
 * Writes a text as a single-quoted JavaScript string literal.
 * A JSON message is full of double quotes, which need no escaping between single quotes.
 *
 * @param {string} text - The text to write.
 * @returns {string} The string literal, with its quotes.
 */
export function toStringLiteral(text) {
  // JSON.stringify escapes every backslash, line break and double quote. Its double quotes go back to plain ones and the single quotes are escaped instead.
  const escaped = JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, '\\\'');
  return `'${escaped}'`;
}

/**
 * Writes the access to a property of an object in JavaScript code.
 * A name that is a valid identifier comes after a dot, as in `.placeOrder`.
 * Any other name, such as an operation id with a dash, comes in brackets, as in `['place-order']`.
 *
 * @param {string} name - The name of the property.
 * @returns {string} The code that follows the object.
 */
export function toPropertyAccess(name) {
  return (/^[A-Za-z_$][\w$]*$/).test(name) ? `.${name}` : `[${toStringLiteral(name)}]`;
}

/**
 * Writes a text of the AsyncAPI document so that it can go into a block comment: every `*` + `/` pair,
 * which would end the comment, gets a backslash between the two characters.
 *
 * @param {string} text - The text to write.
 * @returns {string} The text, without the end of a block comment in it.
 */
export function escapeCommentEnd(text) {
  return text.replaceAll('*/', '*\\/');
}
