/* eslint-disable sonarjs/no-duplicate-string */
const path = require('path');
const { 
  configureReact,
  renderReact,
  saveRenderedReactContent,
} = require('../lib/renderer/react');

jest.mock('../lib/utils');
jest.mock('@asyncapi/generator-react-sdk');

describe('React renderer', () => {
  describe('saveRenderedReactContent', () => {
    let util;
    let AsyncReactSDK;
    beforeAll(() => {
      util = require('../lib/utils');
      AsyncReactSDK = require('@asyncapi/generator-react-sdk');
    });

    it('works transpilation', async () => {
      await configureReact('../file', '../dir', '../file');
      expect(AsyncReactSDK.transpileFiles).toHaveBeenCalledTimes(1);
    });

    it('works rendering', async () => {
      await renderReact({}, '../file', {}, '../file', '../dir', '../location', {}, false, '');
      expect(AsyncReactSDK.renderTemplate).toHaveBeenCalledTimes(1);
    });
    
    it('works saving single rendered content', async () => {
      const content = {
        content: 'Content',
        metadata: {
          fileName: 'file.html',
        }
      };

      await saveRenderedReactContent(content, '../some/path');
      expect(util.writeFile).toHaveBeenCalledTimes(1);
    });

    it.each([
      'models.js',
      'models.js-backup',
    ])('preserves the parent directory when renaming a file inside %s', async (directory) => {
      const outputDir = path.join('output', directory);
      const outputPath = path.join(outputDir, 'models.js');

      const content = {
        content: 'GENERATED',
        metadata: {
          fileName: 'User.ts',
        }
      };

      await saveRenderedReactContent(content, outputPath);

      expect(util.writeFile).toHaveBeenCalledTimes(1);
      expect(util.writeFile).toHaveBeenCalledWith(
        path.join(outputDir, 'User.ts'),
        'GENERATED',
        { mode: 0o666 }
      );
    });

    it('preserves the parent directory when renaming multiple rendered files', async () => {
      const outputDir = path.join('output', 'models.js');
      const outputPath = path.join(outputDir, 'models.js');

      const content = [
        {
          content: 'User content',
          metadata: {
            fileName: 'User.ts',
          }
        },
        {
          content: 'Order content',
          metadata: {
            fileName: 'Order.ts',
          }
        },
      ];

      await saveRenderedReactContent(content, outputPath);

      expect(util.writeFile).toHaveBeenCalledTimes(2);
      expect(util.writeFile).toHaveBeenCalledWith(
        path.join(outputDir, 'User.ts'),
        'User content',
        { mode: 0o666 }
      );
      expect(util.writeFile).toHaveBeenCalledWith(
        path.join(outputDir, 'Order.ts'),
        'Order content',
        { mode: 0o666 }
      );
    });

    it('works saving multiple rendered contents', async () => {
      const content = [
        {
          content: 'Content1',
          metadata: {
            fileName: 'file1.html',
          }
        },
        {
          content: 'Content2',
          metadata: {
            fileName: 'file2.html',
          }
        },
      ];

      await saveRenderedReactContent(content, '../some/path');
      expect(util.writeFile).toHaveBeenCalledTimes(2);
    });
  });
});
