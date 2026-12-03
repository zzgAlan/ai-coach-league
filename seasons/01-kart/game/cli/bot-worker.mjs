import {parentPort} from 'node:worker_threads';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';
import {workerEndpoint} from '../src/bot-vm.js';
workerEndpoint(newQuickJSWASMModuleFromVariant(variant),
  listener => parentPort.on('message',listener), msg => parentPort.postMessage(msg));
