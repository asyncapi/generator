/* eslint-disable sonarjs/no-duplicate-string */
import { Text } from '@asyncapi/generator-react-sdk';
import { unsupportedFramework, unsupportedLanguage, unsupportedRole } from '../utils/ErrorHandling';

/**
 * @typedef {'python' | 'javascript' | 'dart' | 'java'} Language
 * Supported programming languages.
 */

/**
 * Mapping of supported programming languages to their default dependency import statements.
 * JavaScript has its statements by role, because a server requires other packages than a client.
 *
 * @type {Record<Language, { dependencies: string[] }>}
 */
const dependenciesConfig = {
  python: {
    dependencies: ['import json', 'import certifi', 'import threading', 'import websocket']
  },
  javascript: {
    client: {
      dependencies: ['const WebSocket = require(\'ws\');']
    },
    server: {
      dependencies: ['const http = require(\'node:http\');', 'const { WebSocketServer } = require(\'ws\');']
    }
  },
  dart: {
    dependencies: ['import \'dart:convert\';', 'import \'package:web_socket_channel/web_socket_channel.dart\';']
  },
  java: {
    quarkus: {
      client: {
        dependencies: ['package com.asyncapi;\n','import io.quarkus.websockets.next.WebSocketClient;',
          'import io.quarkus.websockets.next.WebSocketClientConnection;','import io.quarkus.websockets.next.OnOpen;',
          'import io.quarkus.websockets.next.OnClose;','import io.quarkus.websockets.next.OnError;',
          'import io.quarkus.websockets.next.OnTextMessage;','import io.quarkus.websockets.next.CloseReason;',
          'import jakarta.inject.Inject;','import org.jboss.logging.Logger;']
      },
      connector: {
        dependencies: ['package com.asyncapi;\n','import io.quarkus.websockets.next.WebSocketConnector;',
          'import io.quarkus.websockets.next.WebSocketClientConnection;','import jakarta.inject.Inject;',
          'import jakarta.inject.Singleton;','import jakarta.annotation.PostConstruct;',
          'import io.quarkus.logging.Log;','import io.quarkus.runtime.Startup;']
      },
      producer: {
        dependencies: ['package com.asyncapi;\n','import io.smallrye.reactive.messaging.kafka.KafkaRecord;',
          'import org.eclipse.microprofile.reactive.messaging.Channel;','import org.eclipse.microprofile.reactive.messaging.Emitter;',
          'import org.jboss.logging.Logger;','import org.eclipse.microprofile.reactive.messaging.Message;',
          'import jakarta.enterprise.context.ApplicationScoped;','import jakarta.inject.Inject;','import java.util.UUID;']
      },
      consumer: {
        dependencies: ['package com.asyncapi;\n','import io.smallrye.reactive.messaging.kafka.Record;',
          'import org.eclipse.microprofile.reactive.messaging.Incoming;','import org.jboss.logging.Logger;',
          'import jakarta.enterprise.context.ApplicationScoped;']
      },
      kafkaEndpoint: {
        dependencies: ['package com.asyncapi;\n','import jakarta.inject.Inject;','import jakarta.ws.rs.*;','import jakarta.ws.rs.core.MediaType;',
          'import jakarta.ws.rs.core.Response;','import org.eclipse.microprofile.reactive.messaging.Channel;','import org.eclipse.microprofile.reactive.messaging.Emitter;',
          'import org.eclipse.microprofile.reactive.messaging.Incoming;','import org.eclipse.microprofile.reactive.messaging.Message;',
          'import io.smallrye.reactive.messaging.kafka.Record;','import io.smallrye.reactive.messaging.kafka.KafkaRecord;']
      }
    }
  }
};

/**
 * Helper function to resolve dependencies for framework and role configurations.
 * JavaScript has no frameworks, so its language configuration holds the roles and is resolved the same way.
 *
 * @private
 * @param {Object} frameworkConfig - The framework configuration object.
 * @param {string} role - The role (e.g., 'client', 'connector' for Java).
 * @returns {string[]} Array of dependency strings or empty array.
 * @throws {Error} If the role is not supported by the framework configuration.
 */
function resolveFrameworkDependencies(frameworkConfig, role) {
  if (!role) {
    return frameworkConfig.dependencies || [];
  }

  const supportedRoles = Object.keys(frameworkConfig);
  if (!supportedRoles.includes(role)) {
    throw unsupportedRole(role, supportedRoles);
  }

  return frameworkConfig[role]?.dependencies || frameworkConfig.dependencies || [];
}

/**
 * Helper function to resolve dependencies based on language, framework, and role.
 *
 * @private
 * @param {Language} language - The programming language.
 * @param {string} framework - The framework (e.g., 'quarkus' for Java).
 * @param {string} role - The role (e.g., 'client', 'connector' for Java, 'client', 'server' for JavaScript).
 * @returns {string[]} Array of dependency strings.
 * @throws {Error} When the specified language is not supported.
 * @throws {Error} When the specified framework is not supported for the given language.
 * @throws {Error} When the specified role is not supported for the given language or framework.
 */
function resolveDependencies(language, framework, role) {
  const config = dependenciesConfig[language];
  const supportedLanguages = Object.keys(dependenciesConfig);
  
  if (!config) {
    throw unsupportedLanguage(language, supportedLanguages);
  }
  
  // Handle flat structure (python, dart)
  if (config.dependencies) {
    return config.dependencies;
  }

  // Handle roles without a framework (javascript). Without a role, the dependencies are those of a client.
  if (config.client) {
    return resolveFrameworkDependencies(config, role || 'client');
  }
  
  // Handle nested structure (java with quarkus framework and roles)
  const supportedFrameworks = Object.keys(config);
  
  if (!config[framework]) {
    throw unsupportedFramework(language, framework, supportedFrameworks);
  }
    
  return resolveFrameworkDependencies(config[framework], role);
}

/**
 * Renders the top-of-file dependency statements for the selected programming language.
 *
 * @param {Object} props - Component props.
 * @param {Language} props.language - The programming language for which to render dependency statements.
 * @param {string} [props.framework=''] - The framework (e.g., 'quarkus' for Java).
 * @param {string} [props.role=''] - The role (e.g., 'client', 'connector' for Java, 'client', 'server' for JavaScript). Without a role, JavaScript gets the dependencies of a client.
 * @param {string[]} [props.additionalDependencies=[]] - Optional additional dependencies to include.
 * @returns {JSX.Element} A Text component that contains list of import/require statements.
 * @throws {Error} When the specified language is not supported.
 * @throws {Error} When the specified framework is not supported for the given language.
 * @throws {Error} When the specified role is not supported for the given language or framework.
 * 
 * @example
 * import { DependencyProvider } from "@asyncapi/generator-components";
 * const language = "java";
 * const framework = "quarkus";
 * const role = "client";
 * const additionalDependencies = ["import java.util.concurrent.CompletableFuture;", "import java.time.Duration;"];
 * 
 * function renderDependencyProvider() {
 *   return (
 *     <DependencyProvider 
 *        language={language} 
 *        framework={framework} 
 *        role={role} 
 *        additionalDependencies={additionalDependencies} 
 *     />
 *   )
 * }
 * renderDependencyProvider();
 */
export function DependencyProvider({ language, framework = '', role = '', additionalDependencies = [] }) {
  const dependencies = resolveDependencies(language, framework, role);

  const allDependencies = [...dependencies, ...additionalDependencies];
    
  return (
    <Text>
      {allDependencies.join('\n')}
    </Text>
  );
}