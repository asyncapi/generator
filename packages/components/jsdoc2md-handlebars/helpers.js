const BRACE_ENTITIES = { '{': '&#123;', '}': '&#125;' };

/**
 * Block helper of api.hbs that writes the curly braces of a description as HTML entities.
 *
 * Why: the AsyncAPI website builds api_components.md as MDX, and MDX reads `{...}` outside code as a JavaScript expression.
 * A description such as "as in connect('rooms', { roomId: 'lobby' })" then fails the build of the website.
 * Braces inside a code span are left as they are: MDX does not read them, and an entity there would be shown as text.
 *
 * @param {object} options - The options that Handlebars passes to a block helper.
 * @returns {string} The content of the block with the braces outside code spans written as entities.
 */
function escapeBraces(options) {
  return options.fn(this).replace(/`[^`]*`|[{}]/g, (match) => BRACE_ENTITIES[match] || match);
}

module.exports = { escapeBraces };
