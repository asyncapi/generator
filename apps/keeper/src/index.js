import { parseAsyncAPIDocumentFromFile } from './utils.js';
import Ajv from 'ajv';

const ajv = new Ajv({ strict: false, allErrors: true });

/**
 * Escapes a single segment for use in a JSON Pointer (RFC 6901).
 * @param {string} segment - The raw key of an object property.
 * @returns {string} The escaped segment.
 */
function escapeJsonPointerSegment(segment) {
  return String(segment).replace(/~/g, '~0').replace(/\//g, '~1');
}

/**
 * Resolves a JSON Schema `$id` against the enclosing resource base, if the
 * result can be expressed as an absolute URI.
 * @param {string} id - The raw `$id` value.
 * @param {string|undefined} base - The nearest enclosing absolute resource URI.
 * @returns {string|undefined} The absolute resource URI, or undefined.
 */
function resolveResourceBase(id, base) {
  try {
    return new URL(id, base).href;
  } catch {
    return undefined;
  }
}

/**
 * Returns the resource scope for a cloned node, starting a new resource when
 * the node declares a non-empty `$id` that is not a fragment-only identifier.
 * A fragment-only `$id` (for example `#comment`) is an anchor inside the
 * enclosing resource, not a new resource.
 */
function resourceForNode(node, pointer, resource) {
  if (
    !Array.isArray(node) &&
    typeof node.$id === 'string' &&
    node.$id.length > 0 &&
    !node.$id.startsWith('#')
  ) {
    return { pointer, base: resolveResourceBase(node.$id, resource.base) };
  }
  return resource;
}

/**
 * Copies a schema key as an own data property. A plain assignment for
 * `__proto__` would invoke the inherited setter instead of keeping the value
 * (for example inside `const`).
 */
function copyOwnProperty(target, key, value) {
  if (key === '__proto__') {
    Object.defineProperty(target, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true
    });
  } else {
    target[key] = value;
  }
}

/**
 * Builds a `$ref` to an ancestor node, relative to the current `$id` resource.
 * References across resource boundaries use the ancestor resource's absolute
 * URI; if that cannot be expressed, compilation fails instead of emitting a
 * reference that resolves to the wrong schema.
 */
function referenceToAncestor(ancestor, resource) {
  const fragment = ancestor.pointer.slice(ancestor.resource.pointer.length);
  if (ancestor.resource === resource) {
    return { $ref: `#${fragment}` };
  }
  if (!ancestor.resource.base) {
    throw new Error(
      'Cannot express a recursive reference across an $id scope without an absolute resource URI.'
    );
  }
  if (!fragment) {
    return { $ref: ancestor.resource.base };
  }
  // A URI fragment in an $id is an anchor, not a pointer prefix. Adding a
  // JSON Pointer replaces that fragment; the anchor is kept only when the
  // reference targets the anchored resource itself.
  const base = ancestor.resource.base.replace(/#.*$/, '');
  return { $ref: `${base}#${fragment}` };
}

function referenceToTarget(target, resource) {
  if (target.resource === resource) {
    return { $ref: `#${target.pointer.slice(target.resource.pointer.length)}` };
  }
  if (!target.resource.base) {
    throw new Error(
      'Cannot express a reference across an $id scope without an absolute resource URI.'
    );
  }
  const fragment = target.pointer.slice(target.resource.pointer.length);
  if (!fragment) {
    return { $ref: target.resource.base };
  }
  const base = target.resource.base.replace(/#.*$/, '');
  return { $ref: `${base}#${fragment}` };
}

/**
 * Clones a JSON Schema and replaces circular object references with local `$ref`
 * pointers into the cloned schema. The AsyncAPI Parser turns a circular `$ref`
 * in a recursive payload (for example a comment whose replies are comments) into
 * an object that contains itself, which makes AJV recurse until the stack
 * overflows. Local JSON Pointer `$ref`s let AJV compile and validate the
 * recursion instead. Pointer segments are percent-encoded for URI fragments,
 * and references that cross an `$id` resource use the target resource's URI.
 * Completed schema nodes are tracked so a shared schema is cloned once and
 * later occurrences become references instead of expanding again. Data
 * keywords such as `default`, `const`, and `enum` are cloned as data, with
 * shared values kept shared and no `$ref` inserted.
 * @param {object} schema - The JSON Schema to clone.
 * @returns {object} A clone with circular references expressed as `$ref` objects.
 */
function replaceCircularReferences(schema) {
  if (schema === null || typeof schema !== 'object') {
    return schema;
  }

  const ancestorPaths = new Map();
  const completedPaths = new Map();
  const dataMemo = new Map();
  const rootResource = { pointer: '', base: undefined };
  const dataKeys = new Set(['default', 'const', 'enum', 'examples', 'example']);
  const schemaMapKeys = new Set([
    'properties',
    'patternProperties',
    'definitions',
    '$defs',
    'dependentSchemas',
    'dependencies'
  ]);
  const sameResource = (a, b) => {
    if (a === b) {
      return true;
    }
    return Boolean(a.base && b.base && a.base === b.base);
  };
  const findCompleted = (node, resource) => {
    const entries = completedPaths.get(node);
    if (!entries) {
      return undefined;
    }
    return entries.find((entry) => sameResource(entry.resource, resource));
  };
  const rememberCompleted = (node, entry) => {
    const entries = completedPaths.get(node);
    if (entries) {
      entries.push(entry);
    } else {
      completedPaths.set(node, [entry]);
    }
  };

  const cloneData = (value) => {
    if (value === null || typeof value !== 'object') {
      return value;
    }
    if (dataMemo.has(value)) {
      return dataMemo.get(value);
    }
    let result;
    if (Array.isArray(value)) {
      result = [];
      dataMemo.set(value, result);
      for (const item of value) {
        result.push(cloneData(item));
      }
    } else {
      result = {};
      dataMemo.set(value, result);
      for (const key of Object.keys(value)) {
        copyOwnProperty(result, key, cloneData(value[key]));
      }
    }
    return result;
  };

  const pointerAliases = [];
  const clone = (node, pointer, resource, asSchemaMap = false) => {
    if (node === null || typeof node !== 'object') {
      return node;
    }
    if (ancestorPaths.has(node)) {
      return referenceToAncestor(ancestorPaths.get(node), resource);
    }
    const nodeResource = asSchemaMap ? resource : resourceForNode(node, pointer, resource);
    const completed = findCompleted(node, nodeResource);
    if (completed) {
      if (completed.pointer !== pointer && sameResource(completed.resource, nodeResource)) {
        const fromFragment = pointer.slice(nodeResource.pointer.length);
        const toFragment = completed.pointer.slice(completed.resource.pointer.length);
        if (fromFragment && fromFragment !== toFragment) {
          pointerAliases.push({ fromFragment, toFragment, base: nodeResource.base });
        }
      }
      return referenceToTarget(completed, resource);
    }
    ancestorPaths.set(node, { pointer, resource: nodeResource });
    let result;
    if (Array.isArray(node)) {
      result = node.map((item, index) => clone(item, `${pointer}/${index}`, nodeResource));
    } else {
      result = {};
      for (const key of Object.keys(node)) {
        const escapedKey = encodeURIComponent(escapeJsonPointerSegment(key));
        let value;
        if (asSchemaMap) {
          value = clone(node[key], `${pointer}/${escapedKey}`, nodeResource);
        } else if (schemaMapKeys.has(key)) {
          value = clone(node[key], `${pointer}/${escapedKey}`, nodeResource, true);
        } else if (dataKeys.has(key)) {
          value = cloneData(node[key]);
        } else {
          value = clone(node[key], `${pointer}/${escapedKey}`, nodeResource);
        }
        copyOwnProperty(result, key, value);
      }
    }
    ancestorPaths.delete(node);
    rememberCompleted(node, { pointer, resource: nodeResource });
    return result;
  };

  const rewritten = clone(schema, '', rootResource);
  if (pointerAliases.length === 0) {
    return rewritten;
  }
  const rewriteReference = (reference) => {
    for (const alias of pointerAliases) {
      const matches = (fragment) =>
        fragment === alias.fromFragment || fragment.startsWith(`${alias.fromFragment}/`);
      const replace = (fragment) =>
        `${alias.toFragment}${fragment.slice(alias.fromFragment.length)}`;
      if (reference.startsWith('#')) {
        const fragment = reference.slice(1);
        if (matches(fragment)) {
          return `#${replace(fragment)}`;
        }
      }
      if (alias.base) {
        const prefix = `${alias.base.replace(/#.*$/, '')}#`;
        if (reference.startsWith(prefix)) {
          const fragment = reference.slice(prefix.length);
          if (matches(fragment)) {
            return `${prefix}${replace(fragment)}`;
          }
        }
      }
    }
    return reference;
  };
  const rewriteSchemaReferences = (value) => {
    if (value === null || typeof value !== 'object') {
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        rewriteSchemaReferences(item);
      }
      return;
    }
    if (typeof value.$ref === 'string') {
      value.$ref = rewriteReference(value.$ref);
    }
    for (const key of Object.keys(value)) {
      if (!dataKeys.has(key)) {
        rewriteSchemaReferences(value[key]);
      }
    }
  };
  rewriteSchemaReferences(rewritten);
  return rewritten;
}

const compiledSchemaCache = new WeakMap();
const rewrittenSchemaCache = new WeakMap();

/**
 * Compiles a single JSON Schema for validation.
 * Circular references in the schema are rewritten as local `$ref` pointers
 * before compilation, so recursive schemas are supported. Repeated calls with
 * the same schema object return the cached validator, so a schema with `$id`
 * can be compiled more than once against the shared AJV instance.
 * @param {object} schema - The JSON Schema object to compile.
 * @returns {function} A compiled schema validator function.
 * @throws {Error} Throws error if AJV cannot compile the schema.
 */
export function compileSchema(schema) {
  if (schema !== null && typeof schema === 'object') {
    const cached = compiledSchemaCache.get(schema);
    if (cached) {
      return cached;
    }
  }
  const cacheable = schema !== null && typeof schema === 'object';
  let rewritten;
  if (cacheable && rewrittenSchemaCache.has(schema)) {
    rewritten = rewrittenSchemaCache.get(schema);
  } else {
    rewritten = replaceCircularReferences(schema);
    if (cacheable) {
      rewrittenSchemaCache.set(schema, rewritten);
    }
  }
  const schemasBefore = new Set(Object.keys(ajv.schemas));
  const refsBefore = new Set(Object.keys(ajv.refs || {}));
  const anonymousRefBefore = ajv.refs ? ajv.refs[''] : undefined;
  let compiled;
  try {
    compiled = ajv.compile(rewritten);
  } catch (error) {
    // AJV may register $id values before compilation fails. Remove only the
    // registrations added by this failed attempt so a later retry can compile
    // the same rewritten schema after its missing targets exist.
    const addedIds = new Set();
    for (const id of Object.keys(ajv.schemas)) {
      if (!schemasBefore.has(id)) {
        addedIds.add(id);
      }
    }
    for (const id of Object.keys(ajv.refs || {})) {
      if (!refsBefore.has(id)) {
        addedIds.add(id);
      }
    }
    for (const id of addedIds) {
      try {
        ajv.removeSchema(id);
      } catch {
        // Ignore cleanup errors and preserve the original compile failure.
      }
    }
    if (ajv._cache && typeof ajv._cache.delete === 'function') {
      ajv._cache.delete(rewritten);
    }
    if (anonymousRefBefore !== undefined && ajv.refs && ajv.refs[''] !== anonymousRefBefore) {
      ajv.refs[''] = anonymousRefBefore;
    }
    if (cacheable) {
      rewrittenSchemaCache.delete(schema);
    }
    throw error;
  }
  if (cacheable) {
    compiledSchemaCache.set(schema, compiled);
  }
  return compiled;
}

/**
 * Compiles multiple JSON Schemas for validation.
 * @param {Array<object>} schemas - Array of JSON Schema objects to compile.
 * @returns {Array<function>} Array of compiled schema validator functions.
 * @throws {Error} Throws error if AJV cannot compile a schema.
 */
export function compileSchemas(schemas) {
  if (!Array.isArray(schemas)) {
    throw new Error('Invalid "schemas" parameter: must be an array.');
  }
  const compiledSchemas = [];
  for (const schema of schemas) {
    compiledSchemas.push(compileSchema(schema));
  }
  return compiledSchemas;
}

/**
 * Compiles message schemas from an AsyncAPI document for a specific operation.
 * @async
 * @param {string} asyncapiFilepath - Path to the AsyncAPI document file
 * @param {string} operationId - ID of the operation to extract message schemas from
 * @returns {Promise<Array<function>>} A Promise that resolves to an array of compiled schema validator functions.
 * @throws {Error} When operationId is invalid or when the operation/messages can't be found.
 */
export async function compileSchemasByOperationId(asyncapiFilepath, operationId) {
  if (typeof operationId !== 'string' || !operationId.trim()) {
    throw new Error(`Invalid "operationId" parameter: must be a non-empty string, received ${operationId}`);  
  }
  const asyncapi = await parseAsyncAPIDocumentFromFile(asyncapiFilepath);
  const operation = asyncapi.operations().get(operationId);
  if (!operation) {
    throw new Error(`Operation with ID "${operationId}" not found in the AsyncAPI document.`);
  }
  const messages = operation.messages().all();
  if (!messages || messages.length === 0) {
    console.warn(`No messages found for operation ID "${operationId}".`);
    return [];
  }
  const schemas = messages
    .filter(message => message.hasPayload())
    .map(message => message.payload().json());  
  return compileSchemas(schemas);
}

/**
 * Validates a message payload against a compiled message schema.
 *
 * @param {function} compiledSchema - Compiled schema validator function.
 * @param {object} message - The message payload to validate.
 * @returns {{ isValid: boolean, validationErrors?: Array<object> }} Object containing validation result.
 * If invalid, `validationErrors` will contain the validation errors.
 * @throws {Error} When message parameter is null/undefined or compiledSchema is not a function.
 */
export function validateMessage(compiledSchema, message) {
  if (message === undefined) {
    throw new Error(`Invalid "message" parameter: expected a value to validate, but received ${message}`);
  }
  if (typeof compiledSchema !== 'function') {
    throw new Error(`Invalid "compiledSchema" parameter: expected a validator function, received ${typeof compiledSchema}`);
  }
  const validate = compiledSchema(message);
  if (validate) {
    return { isValid: true };
  }
  return {
    isValid: false,
    validationErrors: compiledSchema.errors || []
  };
}