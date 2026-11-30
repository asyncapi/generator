const { toKebabCase } = require('./utils');

/**
 * Get the name of the file that a template generates for one channel, without the extension.
 * A template that writes one file per channel and the code that imports those files both take the name from here.
 *
 * @example
 * getChannelFileName(channel) // 'chat-room' for the channel `chatRoom`
 *
 * @param {object} channel - The AsyncAPI channel object.
 *
 * @returns {string} - The id of the channel in kebab-case.
 */
const getChannelFileName = (channel) => {
  return toKebabCase(channel.id());
};

module.exports = {
  getChannelFileName
};
