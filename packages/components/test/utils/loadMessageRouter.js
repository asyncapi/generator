import { render } from '@asyncapi/generator-react-sdk';
import { MessageRouter } from '../../src/index';

/**
 * Renders the JavaScript module of MessageRouter and runs it, so that a test can call the functions it exports.
 * `validateMessage` of @asyncapi/keeper is the only thing the module requires. The package doesn't depend on @asyncapi/keeper,
 * so this one does what the real one does: it runs the compiled schema, a function that returns whether the message is valid, and reports the result.
 *
 * @param {Array<Object>} receiveOperations - The receive operations of a parsed AsyncAPI document.
 * @returns {{ parseMessage: function, routeMessage: function }} What the rendered module exports.
 */
export function loadMessageRouter(receiveOperations) {
  const source = render(<MessageRouter language="javascript" receiveOperations={receiveOperations} />);
  const keeper = { validateMessage: (compiledSchema, message) => ({ isValid: compiledSchema(message) }) };
  const requireKeeper = (name) => {
    if (name !== '@asyncapi/keeper') {
      throw new Error(`Unexpected require of ${name}`);
    }
    return keeper;
  };
  const routerModule = { exports: {} };
  new Function('require', 'module', source)(requireKeeper, routerModule);
  return routerModule.exports;
}
