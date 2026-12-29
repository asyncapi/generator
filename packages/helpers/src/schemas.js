const { escapeCommentEnd } = require('./utils');

/**
 * List the JSDoc types of a schema, each of them once.
 *
 * @param {object} [schema] - The AsyncAPI schema object.
 * @param {string} fallbackType - The JSDoc type of a schema without a type, and of no schema.
 *
 * @returns {string[]} The JSDoc types.
 */
const getJSDocTypes = (schema, fallbackType) => {
  // Why: `type` is one name or an array of names, such as `['string', 'null']` (JSON Schema Validation draft-07, section 6.1.1).
  const schemaTypes = [schema?.type()].flat().filter(Boolean);
  if (schemaTypes.length === 0) {
    return [fallbackType];
  }
  // JSDoc has no `integer` type: a JSON Schema integer is a JavaScript number.
  const types = schemaTypes.map((schemaType) => (schemaType === 'integer' ? 'number' : schemaType));
  return [...new Set(types)];
};

/**
 * Build the JSDoc type of a schema, the text that goes between the braces of a `@param` line.
 * The `integer` type becomes `number`, and the types of a schema that has several are separated by `|`.
 *
 * @example
 * // `schema` is the schema `{ type: ['integer', 'null'] }`
 * getJSDocType(schema)
 * // 'number|null'
 *
 * @param {object} [schema] - The AsyncAPI schema object, or `undefined` when there is none.
 * @param {string} [fallbackType='*'] - The JSDoc type of a schema without a type, and of no schema. `*` is any value.
 *
 * @returns {string} The JSDoc type.
 */
const getJSDocType = (schema, fallbackType = '*') => {
  return getJSDocTypes(schema, fallbackType).join('|');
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
  const types = getJSDocTypes(field, 'string');
  const type = types.join('|');
  const paramName = scopePropName ? `${scopePropName}.${escapeCommentEnd(fieldName)}` : escapeCommentEnd(fieldName);

  let defaultValue = field.default();
  // A default value that is a string goes in quotes, also when it is empty or when the property has several types.
  if (typeof defaultValue === 'string') {
    defaultValue = `'${defaultValue}'`;
  } else if (defaultValue !== undefined) {
    // An array or an object is written as JSON: as text, an array loses its brackets and an object becomes `[object Object]`.
    defaultValue = JSON.stringify(defaultValue);
  }

  let line = ` * @param {${type}} ${paramName}`;
  if (defaultValue !== undefined) {
    line = ` * @param {${type}} [${paramName}=${escapeCommentEnd(defaultValue)}]`;
  }

  if (types.includes('object')) {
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
  getJSDocParam,
  getJSDocType
};
