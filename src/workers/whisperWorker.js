import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;

const pipelineCache = new Map();

async function getTranscriber(modelId) {
  if (pipelineCache.has(modelId)) {
    return pipelineCache.get(modelId);
  }

  const pipe = await pipeline('automatic-speech-recognition', modelId, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: (info) => {
      self.postMessage({ type: 'progress', payload: info });
    },
  });

  pipelineCache.set(modelId, pipe);
  return pipe;
}

self.onmessage = async (event) => {
  const { id, audioFloat32, language = 'en' } = event.data;

  try {
    const isEnglish = language !== 'auto' && (!language || language.startsWith('en'));
    const modelId = isEnglish
      ? 'onnx-community/whisper-base.en_timestamped'
      : 'onnx-community/whisper-base_timestamped';

    self.postMessage({
      type: 'status',
      payload: `Loading ${isEnglish ? 'Whisper Base English' : 'Whisper Base Multilingual'} (~73 MB first run)...`,
    });

    const transcriber = await getTranscriber(modelId);

    self.postMessage({
      type: 'status',
      payload: 'Aligning word-level timestamps on device...',
    });

    const options = {
      return_timestamps: 'word',
      chunk_length_s: 30,
      stride_length_s: 5,
    };

    // Multilingual model supports language code; English-only (.en) errors if language is set
    if (!isEnglish && language && language !== 'auto') {
      options.language = language.split('-')[0];
    }

    const result = await transcriber(audioFloat32, options);

    self.postMessage({
      type: 'result',
      id,
      payload: {
        text: result?.text || '',
        chunks: Array.isArray(result?.chunks) ? result.chunks : [],
      },
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      id,
      payload: err?.message || 'Local Whisper worker failed.',
    });
  }
};
