---
library_name: transformers
pipeline_tag: automatic-speech-recognition
base_model: openai/whisper-small
tags:
- whisper
- wes
---
# Turaco ASR Small V3

Cameroon Pidgin English transcription. Use 16 kHz mono audio and English transcription mode.
Fine-tuned from openai/whisper-small (973afd24965f72e36ca33b3055d56a652f456b4d) on 8,464 validated Common Voice 27.0 WES recordings (9.624 hours, 16 speaker IDs). Lowest validation WER + CER selected on 92 clips.

| Model | WER (%) | CER (%) |
|---|---:|---:|
| turaco-research/turaco-asr-wes-base | 37.1032 | 21.2605 |
| V3 | 22.0955 | 11.3490 |

Both models used greedy decoding on the same 454 clips covering 50 held-out prompts, with case and punctuation normalization. Speakers overlap training. These scores measure read speech on new sentences. Performance on unfamiliar speakers, noisy audio and spontaneous speech remains unverified. Review transcripts before relying on them.
