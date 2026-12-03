import variant from '@jitl/quickjs-wasmfile-release-sync';
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import {newVariant,newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';
import {workerEndpoint} from './bot-vm.js';
workerEndpoint(newQuickJSWASMModuleFromVariant(newVariant(variant,{wasmLocation:wasmUrl})),
  listener => {self.onmessage = event => listener(event.data);}, msg => self.postMessage(msg));
