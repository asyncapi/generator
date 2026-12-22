const {
  isIdentifierName,
  isKeyword,
  isReservedWord,
  isStrictReservedWord,
  isStrictBindReservedWord,
} = require('@babel/helper-validator-identifier');
const { parser: pythonParser } = require('@lezer/python');
const javaParser = require('java-parser');
const hljs = require('highlight.js/lib/core');
const dartLang = require('highlight.js/lib/languages/dart');

hljs.registerLanguage('dart', dartLang);

const extractKeywords = (lang, extraReserved = []) => {
  const { keywords = {} } = hljs.getLanguage(lang) || {};
  const list = [
    ...(Array.isArray(keywords.keyword) ? keywords.keyword : []),
    ...(Array.isArray(keywords.literal) ? keywords.literal : []),
    ...extraReserved,
  ];
  return new Set(list.map((kw) => kw.trim()).filter(Boolean));
};

const PYTHON_XID_REGEX = /^[\p{XID_Start}_]\p{XID_Continue}*$/u;

const isValidPythonIdentifier = (name) => {
  if (!PYTHON_XID_REGEX.test(name)) {
    return false;
  }
  const prefix = 'def ';
  const tree = pythonParser.parse(`${prefix}${name}(): pass`);
  let hasError = false;
  tree.iterate({
    enter: (node) => {
      if (node.type.isError) {
        hasError = true;
      }
    },
  });
  const fn = tree.topNode.firstChild;
  const varNode = fn?.name === 'FunctionDefinition' ? fn.getChild('VariableName') : null;
  return !hasError && varNode?.from === prefix.length && varNode?.to === prefix.length + name.length;
};

const isValidJavaIdentifier = (name) => {
  if ((/\s/).test(name)) {
    return false;
  }
  try {
    const cst = javaParser.parse(`class ${name} {}`);
    const typeDecls = cst.children?.ordinaryCompilationUnit?.[0]?.children?.typeDeclaration;
    if (typeDecls?.length !== 1) {
      return false;
    }
    const ident = typeDecls[0]?.children?.classDeclaration?.[0]?.children?.normalClassDeclaration?.[0]
      ?.children?.typeIdentifier?.[0]?.children?.Identifier?.[0]?.image;
    return ident === name;
  } catch {
    return false;
  }
};

const LANGUAGE_RULES = {
  javascript: {
    validate: (name) =>
      isIdentifierName(name)
      && !isKeyword(name)
      && !isReservedWord(name, true)
      && !isStrictReservedWord(name, true)
      && !isStrictBindReservedWord(name, true),
    invalidCharRegex: /[^\p{ID_Continue}$]+/gu,
  },
  python: {
    validate: isValidPythonIdentifier,
    invalidCharRegex: /[^\p{XID_Continue}]+/gu,
  },
  java: {
    validate: isValidJavaIdentifier,
    invalidCharRegex: /[^\p{L}\p{N}_$]+/gu,
  },
  dart: {
    keywords: extractKeywords('dart', ['false', 'null', 'true']),
    pattern: /^[a-zA-Z_$][a-zA-Z0-9_$]*$/,
    invalidCharRegex: /[^a-zA-Z0-9_$]+/g,
  },
};

const normalizeLanguage = (lang) => {
  if (typeof lang !== 'string') {
    return null;
  }
  const lower = lang.toLowerCase();
  return lower === 'typescript' ? 'javascript' : lower;
};

const resolveLanguageRule = (lang) => {
  const key = normalizeLanguage(lang);
  if (!key || !LANGUAGE_RULES[key]) {
    throw new Error(`Unsupported language: ${lang}`);
  }
  return LANGUAGE_RULES[key];
};

/**
 * Validate whether a string is a valid, non-reserved variable/class identifier in the given language.
 *
 * @param {string} name - The identifier candidate to validate.
 * @param {string} [lang='javascript'] - Target language ('javascript', 'typescript', 'python', 'java', 'dart').
 * @returns {boolean} True if `name` is a valid, non-reserved identifier in `lang`.
 * @throws {Error} When `lang` is not a supported language.
 */
const validateVariableLang = (name, lang = 'javascript') => {
  const rule = resolveLanguageRule(lang);
  if (typeof name !== 'string' || name.length === 0) {
    return false;
  }
  if (rule.validate) {
    return rule.validate(name);
  }
  return rule.pattern.test(name) && !rule.keywords.has(name);
};

/**
 * Sanitize an arbitrary string into a valid identifier for the target language.
 *
 * @param {string} rawName - Raw name (e.g. AsyncAPI info.title or customClientName).
 * @param {string} lang - Target language.
 * @returns {string} A valid identifier in `lang`.
 */
const isDartPrivateIdentifier = (name, lang) =>
  normalizeLanguage(lang) === 'dart' && name.startsWith('_');

const sanitizeIdentifier = (rawName, lang) => {
  const rule = resolveLanguageRule(lang);
  const parts = String(rawName)
    .split(rule.invalidCharRegex)
    .filter(Boolean);

  let candidate = parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

  if (!candidate) {
    candidate = 'Client';
  }
  if (!validateVariableLang(candidate, lang) || isDartPrivateIdentifier(candidate, lang)) {
    candidate = `Client${candidate}`;
  }
  return candidate;
};

/**
 * Validate and retrieve the AsyncAPI info object from an AsyncAPI document.
 *
 * Throws an error if the provided AsyncAPI document has no `info` section.
 *
 * @param {object} asyncapi - The AsyncAPI document object.
 * @returns {object} The validated info object from the AsyncAPI document.
 */
const getInfo = (asyncapi) => {
  if (!asyncapi) {
    throw new Error('Make sure you pass AsyncAPI document as an argument.');
  }
  if (!asyncapi.info) {
    throw new Error('Provided AsyncAPI document doesn\'t contain Info object.');
  }
  const info = asyncapi.info();
  if (!info) {
    throw new Error('AsyncAPI document info object cannot be empty.');
  }
  return info;
};

/**
 * Validate and retrieve the AsyncAPI title parameter in the info object.
 *
 * Throws an error if the provided AsyncAPI info object lacks a `title` parameter.
 *
 * @param {object} asyncapi - The AsyncAPI document object.
 * @throws {Error} When `title` is `null` or `undefined` or `empty string`  .
 * @returns {string} The retrieved `title` parameter.
 */
const getTitle = asyncapi => {
  const info = getInfo(asyncapi);
  if (!info.title) {
    throw new Error('Provided AsyncAPI document info field doesn\'t contain title.');
  }
  const title = info.title();
  if (title === '') {
    throw new Error('AsyncAPI document title cannot be an empty string.');
  }

  return title;
};
/**
 * Get client name from AsyncAPI info.title or uses a custom name if provided,
 * sanitized to be a valid identifier in the target language.
 *
 * @param {object} asyncapi - The AsyncAPI document object.
 * @param {boolean} appendClientSuffix - Whether to append "Client" to the generated name
 * @param {string} [customClientName] - Optional custom client name to use instead of generating from title
 * @param {string} [lang='javascript'] - Target language for identifier validation
 *
 * @returns {string} The formatted client name, either the custom name or a generated name based on the title
 */
const getClientName = (asyncapi, appendClientSuffix, customClientName, lang = 'javascript') => {
  if (customClientName) {
    const isValidCustom = validateVariableLang(customClientName, lang) && !isDartPrivateIdentifier(customClientName, lang);
    return isValidCustom ? customClientName : sanitizeIdentifier(customClientName, lang);
  }
  const title = getTitle(asyncapi);
  const baseName = sanitizeIdentifier(title, lang);
  return appendClientSuffix ? `${baseName}Client` : baseName;
};

/**
 * Convert a camelCase or PascalCase string to snake_case.
 * If the string is already in snake_case, it will be returned unchanged.
 *
 * @param {string} camelStr - The string to convert to snake_case
 * @returns {string} The converted snake_case string
 */
const toSnakeCase = (inputStr) => {
  return inputStr
    .replace(/[^\p{L}\p{Nd}_]+/gu, ' ')
    .split(/ |\B(?=\p{Lu})/u)
    .map((word) => word.toLowerCase())
    .join('_');
};

const toCamelCase = (inputStr) => {
  return inputStr
    .replace(/[^a-zA-Z0-9]+(.)?/g, (match, chr) => chr ? chr.toUpperCase() : '')
    .replace(/^./, (match) => match.toLowerCase());
};

const lowerFirst = (inputStr) => {
  return inputStr.charAt(0).toLowerCase() + inputStr.slice(1);
};

const upperFirst = (inputStr) => {
  return inputStr.charAt(0).toUpperCase() + inputStr.slice(1);
};

module.exports = {
  getClientName,
  validateVariableLang,
  getTitle,
  getInfo,
  toSnakeCase,
  toCamelCase,
  lowerFirst,
  upperFirst
};
