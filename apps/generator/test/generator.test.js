/* eslint-disable sonarjs/no-duplicate-string */
const fs = require('fs');
const path = require('path');
const Generator = require('../lib/generator');
const log = require('loglevel');
const unixify = require('unixify');
const dummyYAML = fs.readFileSync(path.resolve(__dirname, './docs/dummy.yml'), 'utf8');

const logMessage = require('./../lib/logMessages.js');

jest.mock('../lib/utils');
jest.mock('../lib/hooksRegistry');
jest.mock('../lib/templates/config/validator');
jest.mock('../lib/templates/config/loader');

beforeEach(() => {
  jest.clearAllMocks();

  const utils = require('../lib/utils');

  utils.__files = {};
  utils.__contentOfFetchedFile = '';
  utils.__isFileSystemPathValue = false;
  utils.__generatorVersion = '';
  utils.__getTemplateDetails = undefined;
});

describe('Generator', () => {
  describe('constructor', () => {
    it('works with minimum amount of params', () => {
      const gen = new Generator('testTemplate', __dirname);
      expect(gen.templateName).toStrictEqual('testTemplate');
      expect(gen.targetDir).toStrictEqual(__dirname);
      expect(gen.entrypoint).toStrictEqual(undefined);
      expect(gen.noOverwriteGlobs).toStrictEqual([]);
      expect(gen.disabledHooks).toStrictEqual({});
      expect(gen.output).toStrictEqual('fs');
      expect(gen.forceWrite).toStrictEqual(false);
      expect(gen.install).toStrictEqual(false);
      expect(gen.templateParams).toStrictEqual({});
      expect(gen.compile).toStrictEqual(true);
    });

    it('works with all the params', () => {
      const gen = new Generator('testTemplate', __dirname, {
        entrypoint: 'test-entrypoint',
        noOverwriteGlobs: ['test-globs'],
        disabledHooks: { 'test-hooks': true, 'generate:after': ['foo', 'bar'], foo: 'bar' },
        output: 'string',
        forceWrite: true,
        install: true,
        templateParams: {
          test: true,
        },
        compile: false,
      });
      expect(gen.templateName).toStrictEqual('testTemplate');
      expect(gen.targetDir).toStrictEqual(__dirname);
      expect(gen.entrypoint).toStrictEqual('test-entrypoint');
      expect(gen.noOverwriteGlobs).toStrictEqual(['test-globs']);
      expect(gen.disabledHooks).toStrictEqual({ 'test-hooks': true, 'generate:after': ['foo', 'bar'], foo: 'bar' });
      expect(gen.output).toStrictEqual('string');
      expect(gen.forceWrite).toStrictEqual(true);
      expect(gen.install).toStrictEqual(true);
      expect(gen.compile).toStrictEqual(false);
      expect(() => gen.templateParams.test).toThrow('Template parameter "test" has not been defined in the Generator Configuration. Please make sure it\'s listed there before you use it in your template.');

      // Mock params on templateConfig so it doesn't fail.
      gen.templateConfig.parameters = { test: {} };

      expect(gen.templateParams.test).toStrictEqual(true);
    });

    it('throws an error indicating an unexpected param was given', () => {
      const t = () => new Generator('testTemplate', __dirname, {
        entrypoint: 'test-entrypoint',
        noOverwriteGlobs: ['test-globs'],
        disabledHooks: { 'test-hooks': true },
        output: 'string',
        forceWrite: true,
        forceInstall: true,
        templateParams: {
          test: true,
        }
      });
      expect(t).toThrow('These options are not supported by the generator: forceInstall');
    });

    it('throws an error indicating multiple unexpected params were given', () => {
      const t = () => new Generator('testTemplate', __dirname, {
        entrypoint: 'test-entrypoint',
        noOverwriteGlobs: ['test-globs'],
        disabledHooks: { 'test-hooks': true },
        output: 'string',
        write: true,
        forceInstall: true,
        templateParams: {
          test: true,
        }
      });
      expect(t).toThrow('These options are not supported by the generator: write, forceInstall');
    });

    it('fails if no templateName is given', () => {
      const t = () => new Generator();
      expect(t).toThrow('No template name has been specified.');
    });

    it('fails if no targetDir is given', () => {
      const t = () => new Generator('testTemplate');
      expect(t).toThrow('No target directory has been specified.');
    });

    it('fails if output is given and is different than "fs" and "string"', () => {
      const t = () => new Generator('testTemplate', __dirname, { output: 'fail' });
      expect(t).toThrow('Invalid output type fail. Valid values are \'fs\' and \'string\'.');
    });
  });

  describe('#generate', () => {
    let asyncApiDocumentMock;
    let xfsMock;
    let util;
    let hooksRegistry;
    let templateConfigValidator;
    let templateConfigLoader;

    const mockMethods = (gen) => {
      gen.verifyTargetDir = jest.fn();
      gen.installTemplate = jest.fn().mockResolvedValue({ name: 'nameOfTestTemplate', path: '/path/to/template/nameOfTestTemplate' });
      gen.configureTemplate = jest.fn();
      gen.registerHooks = jest.fn();
      gen.validateTemplateConfig = jest.fn();
      gen.generateDirectoryStructure = jest.fn();
      gen.launchHook = jest.fn();
      gen.generateFile = jest.fn();
      gen.renderString = jest.fn();
    };

    beforeAll(() => {
      util = require('../lib/utils');
      hooksRegistry = require('../lib/hooksRegistry');
      templateConfigValidator = require('../lib/templates/config/validator');
      templateConfigLoader = require('../lib/templates/config/loader');
      xfsMock = require('fs.extra');
      const { AsyncAPIDocument } = require('@asyncapi/parser/cjs/models/v2/asyncapi');
      asyncApiDocumentMock = new AsyncAPIDocument({ 'x-parser-api-version': 0 });
    });

    it('works with output=fs, forceWrite=false, install=false', async () => {
      const gen = new Generator('testTemplate', __dirname);
      mockMethods(gen);
      await gen.generate(asyncApiDocumentMock);

      expect(xfsMock.mkdirpSync).toHaveBeenCalledWith(__dirname);
      expect(gen.verifyTargetDir).toHaveBeenCalledWith(__dirname);
      expect(gen.installTemplate).toHaveBeenCalledWith(false);
      expect(templateConfigLoader.loadTemplateConfig).toHaveBeenCalled();
      expect(gen.configureTemplate).toHaveBeenCalled();
      expect(hooksRegistry.registerHooks).toHaveBeenCalled();
      expect(templateConfigValidator.validateTemplateConfig).toHaveBeenCalled();
      expect(gen.generateDirectoryStructure).toHaveBeenCalledWith(asyncApiDocumentMock);
      expect(gen.launchHook).toHaveBeenCalledWith('generate:after');

      expect(util.exists).toHaveBeenCalledTimes(0);
      expect(util.readFile).toHaveBeenCalledTimes(0);
      expect(gen.generateFile).toHaveBeenCalledTimes(0);
      expect(gen.renderString).toHaveBeenCalledTimes(0);
    });

    it('works with output=fs, forceWrite=false, install=true', async () => {
      const gen = new Generator('testTemplate', __dirname, { install: true });
      mockMethods(gen);
      await gen.generate(asyncApiDocumentMock);

      expect(xfsMock.mkdirpSync).toHaveBeenCalledWith(__dirname);
      expect(gen.verifyTargetDir).toHaveBeenCalledWith(__dirname);
      expect(gen.installTemplate).toHaveBeenCalledWith(true);
      expect(templateConfigLoader.loadTemplateConfig).toHaveBeenCalled();
      expect(gen.configureTemplate).toHaveBeenCalled();
      expect(hooksRegistry.registerHooks).toHaveBeenCalled();
      expect(templateConfigValidator.validateTemplateConfig).toHaveBeenCalled();
      expect(gen.generateDirectoryStructure).toHaveBeenCalledWith(asyncApiDocumentMock);
      expect(gen.launchHook).toHaveBeenCalledWith('generate:after');

      expect(util.exists).toHaveBeenCalledTimes(0);
      expect(util.readFile).toHaveBeenCalledTimes(0);
      expect(gen.generateFile).toHaveBeenCalledTimes(0);
      expect(gen.renderString).toHaveBeenCalledTimes(0);
    });

    it('works with output=fs, forceWrite=true, install=false', async () => {
      const gen = new Generator('testTemplate', __dirname, { forceWrite: true });
      mockMethods(gen);
      await gen.generate(asyncApiDocumentMock);

      expect(xfsMock.mkdirpSync).toHaveBeenCalledWith(__dirname);
      expect(gen.installTemplate).toHaveBeenCalledWith(false);
      expect(gen.configureTemplate).toHaveBeenCalled();
      expect(hooksRegistry.registerHooks).toHaveBeenCalled();
      expect(templateConfigValidator.validateTemplateConfig).toHaveBeenCalled();
      expect(gen.generateDirectoryStructure).toHaveBeenCalledWith(asyncApiDocumentMock);
      expect(gen.launchHook).toHaveBeenCalledWith('generate:after');

      expect(util.exists).toHaveBeenCalledTimes(0);
      expect(util.readFile).toHaveBeenCalledTimes(0);
      expect(gen.verifyTargetDir).toHaveBeenCalledTimes(0);
      expect(gen.generateFile).toHaveBeenCalledTimes(0);
      expect(gen.renderString).toHaveBeenCalledTimes(0);
    });

    it('works with output=fs, forceWrite=true, install=true', async () => {
      const gen = new Generator('testTemplate', __dirname, { forceWrite: true, install: true });
      mockMethods(gen);
      await gen.generate(asyncApiDocumentMock);

      expect(xfsMock.mkdirpSync).toHaveBeenCalledWith(__dirname);
      expect(gen.installTemplate).toHaveBeenCalledWith(true);
      expect(templateConfigLoader.loadTemplateConfig).toHaveBeenCalled();
      expect(hooksRegistry.registerHooks).toHaveBeenCalled();
      expect(templateConfigValidator.validateTemplateConfig).toHaveBeenCalled();
      expect(gen.generateDirectoryStructure).toHaveBeenCalledWith(asyncApiDocumentMock);
      expect(gen.launchHook).toHaveBeenCalledWith('generate:after');

      expect(util.exists).toHaveBeenCalledTimes(0);
      expect(util.readFile).toHaveBeenCalledTimes(0);
      expect(gen.verifyTargetDir).toHaveBeenCalledTimes(0);
      expect(gen.generateFile).toHaveBeenCalledTimes(0);
      expect(gen.renderString).toHaveBeenCalledTimes(0);
    });

    it('works with output=fs, forceWrite=false, install=false, entrypoint=set', async () => {
      const gen = new Generator('testTemplate', __dirname, { entrypoint: 'file.js' });
      mockMethods(gen);
      util.exists.mockResolvedValue(true);
      await gen.generate(asyncApiDocumentMock);

      expect(xfsMock.mkdirpSync).toHaveBeenCalledWith(__dirname);
      expect(gen.verifyTargetDir).toHaveBeenCalledWith(__dirname);
      expect(gen.installTemplate).toHaveBeenCalledWith(false);
      expect(templateConfigLoader.loadTemplateConfig).toHaveBeenCalled();
      expect(hooksRegistry.registerHooks).toHaveBeenCalled();
      expect(templateConfigValidator.validateTemplateConfig).toHaveBeenCalled();
      expect(gen.launchHook).toHaveBeenCalledWith('generate:after');
      expect(unixify(util.exists.mock.calls[0][0])).toEqual('/path/to/template/nameOfTestTemplate/template/file.js');
      expect(gen.generateFile.mock.calls[0][0]).toEqual(asyncApiDocumentMock);
      expect(gen.generateFile.mock.calls[0][1]).toEqual('file.js');
      expect(unixify(gen.generateFile.mock.calls[0][2])).toEqual('/path/to/template/nameOfTestTemplate/template');
      expect(util.readFile).toHaveBeenCalledTimes(0);
      expect(gen.renderString).toHaveBeenCalledTimes(0);
      expect(gen.generateDirectoryStructure).toHaveBeenCalledTimes(0);
    });

    it('should be able to generate with string inputs', async () => {
      const gen = new Generator('testTemplate', __dirname);
      templateConfigLoader.loadTemplateConfig.mockReturnValue({});
      mockMethods(gen);
      await gen.generate(dummyYAML);

      expect(xfsMock.mkdirpSync).toHaveBeenCalledWith(__dirname);
      expect(gen.installTemplate).toHaveBeenCalledWith(false);
      expect(gen.configureTemplate).toHaveBeenCalled();
      expect(hooksRegistry.registerHooks).toHaveBeenCalled();
      expect(templateConfigValidator.validateTemplateConfig).toHaveBeenCalled();
      expect(gen.launchHook).toHaveBeenCalledWith('generate:after');
      expect(gen.originalAsyncAPI).toBe(dummyYAML);
    });

    it('works with output=string, entrypoint=set, targetDir=null, returns rendered content and skips generate:after hooks', async () => {
      const renderedResult = { content: 'rendered output', metadata: { fileName: 'file.md' } };
      const gen = new Generator('testTemplate', null, { entrypoint: 'file.js', output: 'string' });
      mockMethods(gen);
      gen.renderFile = jest.fn().mockResolvedValue(renderedResult);
      util.exists.mockResolvedValue(true);

      const result = await gen.generate(asyncApiDocumentMock);

      expect(result).toStrictEqual(renderedResult);
      expect(xfsMock.mkdirpSync).not.toHaveBeenCalled();
      expect(gen.verifyTargetDir).not.toHaveBeenCalled();
      expect(gen.launchHook).toHaveBeenCalledWith('generate:before');
      expect(gen.launchHook).not.toHaveBeenCalledWith('generate:after');
      expect(gen.renderFile.mock.calls[0][0]).toEqual(asyncApiDocumentMock);
      expect(unixify(gen.renderFile.mock.calls[0][1])).toEqual('/path/to/template/nameOfTestTemplate/template/file.js');
      expect(gen.generateFile).not.toHaveBeenCalled();
      expect(gen.generateDirectoryStructure).not.toHaveBeenCalled();
    });

    it('works with output=string and non-null targetDir, returns rendered content and still skips generate:after hooks', async () => {
      const renderedResult = [{ content: 'part 1', metadata: { fileName: 'a.md' } }];
      const gen = new Generator('testTemplate', __dirname, { entrypoint: 'file.js', output: 'string' });
      mockMethods(gen);
      gen.renderFile = jest.fn().mockResolvedValue(renderedResult);
      util.exists.mockResolvedValue(true);

      const result = await gen.generate(asyncApiDocumentMock);

      expect(result).toStrictEqual(renderedResult);
      expect(xfsMock.mkdirpSync).not.toHaveBeenCalled();
      expect(gen.launchHook).not.toHaveBeenCalledWith('generate:after');
      expect(gen.renderFile).toHaveBeenCalledTimes(1);
    });

    it('fails with output=string when entrypoint is omitted', async () => {
      const gen = new Generator('testTemplate', __dirname, { output: 'string' });
      await expect(gen.generate(asyncApiDocumentMock)).rejects.toThrow('Parameter entrypoint is required when using output = "string"');
    });

    it('fails if input is not a string nor a parsed AsyncAPI document', async () => {
      const gen = new Generator('testTemplate', __dirname);
      await expect(gen.generate(1)).rejects.toThrow('Parameter "asyncapiDocument" must be a non-empty string or an already parsed AsyncAPI document');
    });
  });

  describe('#generateFromString', () => {
    let generateMock;

    beforeAll(() => {
      generateMock = jest.fn().mockResolvedValue({ content: 'ok' });
    });

    it('calls this.generate and returns its result', async () => {
      const gen = new Generator('testTemplate', __dirname);
      gen.generate = generateMock;
      const result = await gen.generateFromString(dummyYAML);

      expect(generateMock).toHaveBeenCalled();
      expect(result).toStrictEqual({ content: 'ok' });
    });

    it('fails if asyncapiString is not provided', async () => {
      const gen = new Generator('testTemplate', __dirname);
      gen.generate = generateMock;
      expect(() => gen.generateFromString()).rejects.toThrow('Parameter "asyncapiString" must be a non-empty string.');
    });

    it('fails if asyncapiString is not a string', async () => {
      const gen = new Generator('testTemplate', __dirname);
      gen.generate = generateMock;
      expect(() => gen.generateFromString(1)).rejects.toThrow('Parameter "asyncapiString" must be a non-empty string.');
    });
  });

  describe('#generateFromFile', () => {
    it('calls readFile and generateFromString with the right params', async () => {
      const utils = require('../lib/utils');
      const filePath = 'fake-asyncapi.yml';
      utils.__files = {
        [filePath]: 'test content',
      };
      const generateMock = jest.fn().mockResolvedValue({ content: 'from file' });
      const gen = new Generator('testTemplate', __dirname);
      gen.generate = generateMock;
      const result = await gen.generateFromFile(filePath);
      expect(result).toStrictEqual({ content: 'from file' });
      expect(utils.readFile).toHaveBeenCalled();
      expect(utils.readFile.mock.calls[0][0]).toBe(filePath);
      expect(utils.readFile.mock.calls[0][1]).toStrictEqual({ encoding: 'utf8' });
      expect(generateMock.mock.calls[0][0]).toBe('test content');
      expect(generateMock.mock.calls[0][1]).toStrictEqual({ path: filePath });
    });
  });

  describe('#generateFromURL', () => {
    it('calls fetch and generateFromString with the right params', async () => {
      const utils = require('../lib/utils');
      const asyncapiURL = 'http://example.com/fake-asyncapi.yml';
      utils.__contentOfFetchedFile = 'fake text';

      const generateMock = jest.fn().mockResolvedValue({ content: 'from url' });
      const gen = new Generator('testTemplate', __dirname);
      gen.generate = generateMock;
      const result = await gen.generateFromURL(asyncapiURL);
      expect(result).toStrictEqual({ content: 'from url' });
      expect(utils.fetchSpec).toHaveBeenCalled();
      expect(utils.fetchSpec.mock.calls[0][0]).toBe(asyncapiURL);
      expect(generateMock.mock.calls[0][0]).toBe('fake text');
    });
  });

  describe('#installTemplate', () => {
    let ArboristMock;
    let arboristMock;
    let utils;

    beforeEach(() => {
      ArboristMock = require('@npmcli/arborist');
      arboristMock = new ArboristMock();
      utils = require('../lib/utils');
      jest.mock(path.resolve('./testTemplate', 'package.json'), () => ({ name: 'nameOfTestTemplate' }), { virtual: true });
      jest.mock(path.resolve(Generator.DEFAULT_TEMPLATES_DIR, 'nameOfTestTemplate', 'package.json'), () => ({ name: 'nameOfTestTemplate' }), { virtual: true });
    });

    it('works with a file system path', async () => {
      log.debug = jest.fn();
      utils.__getTemplateDetails = { pkgPath: '/path', name: 'test-template' };
      const templatePath = './testTemplate';
      const gen = new Generator(templatePath, __dirname);
      await gen.installTemplate();
      expect(arboristMock.reify).not.toHaveBeenCalled();  
    });

    it('works with a file system path and force = true', async () => {
      log.debug = jest.fn();
      const gen = new Generator('./testTemplate', __dirname);
      await gen.installTemplate(true); 
      //TODO: this test is disabled until we find a solution how to fix jest config in monorepo so it recognize arborist mock
      // setTimeout(() => { // This puts the call at the end of the Node.js event loop queue.
      //   expect(arboristMock.reify).toHaveBeenCalledTimes(1);
      //   expect(arboristMock.reify.mock.calls[0][0]).toStrictEqual({
      //     add: ['./testTemplate'],
      //     saveType: 'prod',
      //     save: false
      //   });
      // }, 0);
      expect(log.debug).toHaveBeenCalledWith(logMessage.installationDebugMessage(logMessage.TEMPLATE_INSTALL_FLAG_MSG));
    });

    it('works with an npm package', async () => {
      utils.__isFileSystemPathValue = false;
      const gen = new Generator('nameOfTestTemplate', __dirname);
      await gen.installTemplate();
      expect(arboristMock.reify).not.toHaveBeenCalled();  
    });

    it('works with an npm package that is installed for the first time', async () => {
      log.debug = jest.fn();
      utils.__getTemplateDetails = undefined;
      const gen = new Generator('nameOfTestTemplate', __dirname, {debug: true});
      await gen.installTemplate();
      //TODO: this test is disabled until we find a solution how to fix jest config in monorepo so it recognize arborist mock
      // setTimeout(() => { // This puts the call at the end of the Node.js event loop queue.
      //   expect(arboristMock.reify).toHaveBeenCalledTimes(1);
      // }, 0);
      expect(log.debug).toHaveBeenCalledWith(logMessage.installationDebugMessage(logMessage.TEMPLATE_INSTALL_DISK_MSG));
    });

    it('works with an npm package and force = true', async () => {
      log.debug = jest.fn();
      utils.__isFileSystemPathValue = false;
      const gen = new Generator('nameOfTestTemplate', __dirname);
      await gen.installTemplate(true);
      //TODO: this test is disabled until we find a solution how to fix jest config in monorepo so it recognize arborist mock
      // setTimeout(() => { // This puts the call at the end of the Node.js event loop queue.
      //   expect(arboristMock.reify).toHaveBeenCalledTimes(1);
      // }, 0);
      expect(log.debug).toHaveBeenCalledWith(logMessage.installationDebugMessage(logMessage.TEMPLATE_INSTALL_FLAG_MSG));
    });

    it('works with a url', async () => {
      utils.__isFileSystemPathValue = false;
      utils.__getTemplateDetails = undefined;
      const gen = new Generator('https://my-test-template.com', __dirname);
      await gen.installTemplate();
      //TODO: this test is disabled until we find a solution how to fix jest config in monorepo so it recognize arborist mock
      // setTimeout(() => { // This puts the call at the end of the Node.js event loop queue.
      //   expect(arboristMock.reify).toHaveBeenCalledTimes(1);
      // }, 0);
      expect(log.debug).toHaveBeenCalledWith(logMessage.installationDebugMessage(logMessage.TEMPLATE_INSTALL_DISK_MSG));
    });

    it('works with a url and force = true', async () => {
      const gen = new Generator('https://my-test-template.com', __dirname);
      await gen.installTemplate(true);
      //TODO: this test is disabled until we find a solution how to fix jest config in monorepo so it recognize arborist mock
      // setTimeout(() => { // This puts the call at the end of the Node.js event loop queue.
      //   expect(arboristMock.reify).toHaveBeenCalledTimes(1);
      // }, 0);
      expect(log.debug).toHaveBeenCalledWith(logMessage.installationDebugMessage(logMessage.TEMPLATE_INSTALL_FLAG_MSG));
    });

    it('works with a path to registry', async () => {
      log.debug = jest.fn();
      const gen = new Generator('nameOfTestTemplate', __dirname, {debug: true, registry: {url: 'some.registry.com', authorizationName: 'sdfsf'}});
      await gen.installTemplate();
      //TODO: this test is disabled until we find a solution how to fix jest config in monorepo so it recognize arborist mock
      // setTimeout(() => { // This puts the call at the end of the Node.js event loop queue.
      //   expect(arboristMock.reify).toHaveBeenCalledTimes(1);
      // });
      expect(log.debug).toHaveBeenCalledWith(logMessage.installationDebugMessage(logMessage.TEMPLATE_INSTALL_DISK_MSG));
    });

    it('throws an error indicating an unexpected param was given for registry configuration', () => {
      const t = () => new Generator('testTemplate', __dirname, {
        url: 'some.url.com',
        privateKey: 'some.key'

      });
      expect(t).toThrow('These options are not supported by the generator: privateKey');
    });
  });

  describe('.getTemplateFile', () => {
    it('retrieves the content of a template file', async () => {
      const utils = require('../lib/utils');
      const filePath = path.resolve(Generator.DEFAULT_TEMPLATES_DIR, 'simple', 'template/static.md');
      utils.__files = {
        [filePath]: 'test content',
      };
      const content = await Generator.getTemplateFile('simple', 'template/static.md');
      expect(utils.readFile).toHaveBeenCalled();
      expect(utils.readFile.mock.calls[0][0]).toBe(filePath);
      expect(content).toBe(utils.__files[filePath]);
    });

    it('retrieves the content of a template file overriding the default template dir', async () => {
      const utils = require('../lib/utils');
      const filePath = path.resolve('~', 'templates', 'simple', 'template/static.md');
      utils.__files = {
        [filePath]: 'test content',
      };
      const content = await Generator.getTemplateFile('simple', 'template/static.md', path.resolve('~', 'templates'));
      expect(utils.readFile).toHaveBeenCalled();
      expect(utils.readFile.mock.calls[0][0]).toBe(filePath);
      expect(content).toBe(utils.__files[filePath]);
    });
  });

  describe('#launchHook', () => {
    it('launch given hook', async () => {
      let iteration = 0;
      const gen = new Generator('testTemplate', __dirname);
      gen.hooks = { 'test-hooks': [function a() { iteration++; }, function b() { iteration++; }] };
      await gen.launchHook('test-hooks');
      expect(iteration).toStrictEqual(2);
    });

    it('launch given hook which is disabled', async () => {
      let iteration = 0;
      const gen = new Generator('testTemplate', __dirname, { disabledHooks: { 'test-hooks': true } });
      gen.hooks = { 'test-hooks': [function a() { iteration++; }, function b() { iteration++; }] };
      await gen.launchHook('test-hooks');
      expect(iteration).toStrictEqual(0);
    });

    it('launch given hook where disabledHooks key has array format for given hook type', async () => {
      let iteration = 0;
      const gen = new Generator('testTemplate', __dirname, { disabledHooks: { 'test-hooks': ['a', 'b'] } });
      gen.hooks = { 'test-hooks': [function a() { iteration++; }, function b() { iteration++; }, function c() { iteration++; }] };
      await gen.launchHook('test-hooks');
      expect(iteration).toStrictEqual(1);
    });

    it('launch given hook where disabledHooks key has array format for given hook type', async () => {
      let iteration = 0;
      const gen = new Generator('testTemplate', __dirname, { disabledHooks: { 'test-hooks': 'c' } });
      gen.hooks = { 'test-hooks': [function a() { iteration++; }, function b() { iteration++; }, function c() { iteration++; }] };
      await gen.launchHook('test-hooks');
      expect(iteration).toStrictEqual(2);
    });
  });

  describe('#isHookAvailable', () => {
    it('given hook type not exist or has empty array', async () => {
      const gen = new Generator('testTemplate', __dirname);
      gen.hooks = { 'test-hooks': [] };
      expect(gen.isHookAvailable('foo-bar')).toStrictEqual(false);
      expect(gen.isHookAvailable('test-hooks')).toStrictEqual(false);
    });

    it('given hook type exist and has hooks', async () => {
      const gen = new Generator('testTemplate', __dirname);
      gen.hooks = { 'test-hooks': ['foo-bar'] };
      expect(gen.isHookAvailable('test-hooks')).toStrictEqual(true);
    });

    it('given hook type is disabled', async () => {
      const gen = new Generator('testTemplate', __dirname, { disabledHooks: { 'test-hooks': true } });
      gen.hooks = { 'test-hooks': ['foo-bar'] };
      expect(gen.isHookAvailable('test-hooks')).toStrictEqual(false);
    });

    it('for given hook type only some hooks are disabled', async () => {
      const gen = new Generator('testTemplate', __dirname, { disabledHooks: { 'test-hooks': ['fooBar'], 'string-test-hooks': 'fooBar' } });
      gen.hooks = { 'test-hooks': [function fooBar() {}, function barFoo() {}], 'string-test-hooks': [function fooBar() {}, function barFoo() {}] };
      expect(gen.isHookAvailable('test-hooks')).toStrictEqual(true);
      expect(gen.isHookAvailable('string-test-hooks')).toStrictEqual(true);
    });

    it('for given hook type whole hooks are disabled', async () => {
      const gen = new Generator('testTemplate', __dirname, { disabledHooks: { 'test-hooks': ['fooBar', 'barFoo'], 'string-test-hooks': 'fooBar' } });
      gen.hooks = { 'test-hooks': [function fooBar() {}, function barFoo() {}], 'string-test-hooks': [function fooBar() {}] };
      expect(gen.isHookAvailable('test-hooks')).toStrictEqual(false);
      expect(gen.isHookAvailable('string-test-hooks')).toStrictEqual(false);
    });
  });
});
