/**
 * Write a value of the AsyncAPI document so that it can go into a block comment: every `*` + `/` pair,
 * which would end the comment, gets a backslash between the two characters.
 *
 * @param {*} value - A text, or a value that is written as text, such as a default value.
 * @returns {string} The text, without the end of a block comment in it.
 */
const escapeCommentEnd = (value) => {
  return String(value).replaceAll('*/', '*\\/');
};

/**
 * Build the lines of `getJSDocParam` for one property, knowing the object schemas that the property is inside of.
 *
 * @param {object} field - The AsyncAPI schema object of the property.
 * @param {string} fieldName - The name of the property.
 * @param {string} [scopePropName] - The JSDoc name of the parameter that holds the property.
 * @param {object[]} parentSchemas - The JSON of every object schema that is being documented around the property.
 *
 * @returns {string} The JSDoc line, or several lines separated by line feeds for a property of type `object`.
 */
const buildJSDocParam = (field, fieldName, scopePropName, parentSchemas) => {
  // JSDoc has no `integer` type: a JSON Schema integer is a JavaScript number.
  const schemaType = field.type() || 'string';
  const type = schemaType === 'integer' ? 'number' : schemaType;
  const paramName = scopePropName ? `${scopePropName}.${escapeCommentEnd(fieldName)}` : escapeCommentEnd(fieldName);

  let defaultValue = field.default();
  if (defaultValue && type === 'string') {
    defaultValue = `'${defaultValue}'`;
  }

  let line = ` * @param {${type}} ${paramName}`;
  if (defaultValue !== undefined) {
    line = ` * @param {${type}} [${paramName}=${escapeCommentEnd(defaultValue)}]`;
  }

  if (type === 'object') {
    // Why: the Parser resolves a `$ref` to a schema that contains it into the same JSON object, so `json()` tells that a schema repeats.
    const schemaJson = field.json();
    if (parentSchemas.includes(schemaJson)) {
      return line;
    }
    // Why: the Parser returns `undefined`, not an empty map, for an object schema without `properties`.
    const properties = field.properties() || {};
    const propertyLines = Object.keys(properties).map((propertyName) => {
      return buildJSDocParam(properties[propertyName], propertyName, paramName, [...parentSchemas, schemaJson]);
    });
    return `${line}\n${propertyLines.join('\n')}`;
  }

  // The lines of a description are joined with one space, without the spaces around each line and without empty lines.
  const descriptionLines = (field.description() || '').split(/\r?\n|\r/).map((descriptionLine) => descriptionLine.trim()).filter(Boolean);
  const description = descriptionLines.length > 0 ? ` - ${escapeCommentEnd(descriptionLines.join(' '))}` : '';
  return `${line}${description}`;
};

/**
 * Build the JSDoc `@param` line that documents one property of a schema, such as a message's headers or payload.
 * A property of type `object` gets its line without a description, followed by one line for each of its own properties.
 * A schema can contain itself, as a `Node` whose `child` is a `Node`: a property that repeats a schema it is inside of
 * gets its line, without its properties again.
 * The end of a block comment in a name, a default value or a description gets a backslash between its two characters,
 * so it doesn't end the comment that the line goes into.
 *
 * @example
 * // `field` is the schema `{ type: 'integer', description: 'Size of the page' }`
 * getJSDocParam(field, 'pageSize', 'options.message.headers')
 * // ' * @param {number} options.message.headers.pageSize - Size of the page'
 *
 * @param {object} field - The AsyncAPI schema object of the property.
 * @param {string} fieldName - The name of the property.
 * @param {string} [scopePropName] - The JSDoc name of the parameter that holds the property, e.g. `options.message.payload`.
 *
 * @returns {string} The JSDoc line, or several lines separated by line feeds for a property of type `object`.
 */
const getJSDocParam = (field, fieldName, scopePropName) => {
  return buildJSDocParam(field, fieldName, scopePropName, []);
};

module.exports = {
  getJSDocParam
};
