---
language:
- wes
license: apache-2.0
pipeline_tag: automatic-speech-recognition
library_name: transformers
tags:
- cameroon-pidgin
- turaco
- experimental
---

# turaco-asr-wes-base

turaco-asr-wes-base is a speech recognition model that transcribes spoken Cameroonian Pidgin English (WES).

This model is part of the **Turaco family**, an initiative developing language and speech technology for low-resource and underrepresented African languages. The model is designed to bring Cameroonian Pidgin transcription to local applications.

This research release includes the full model weights, processor, generation settings, and evaluation results. The checkpoint was reloaded and tested in Transformers. Browser and mobile deployment are goals for future runtime testing.

## Measured results

| Held-out Common Voice split | Base model WER | turaco-asr-wes-base WER | Base model CER | turaco-asr-wes-base CER |
|---|---:|---:|---:|---:|
| All test clips (322) | 86.92% | 40.02% | 59.42% | 24.09% |
| New speakers and prompts (80) | 79.20% | 43.98% | 48.71% | 28.06% |

WER is word error rate and CER is character error rate. Lower is better. The release uses the checkpoint with the lowest development WER (33.38%).

![Word error rates on held-out Common Voice recordings](test-comparison.png)

![Learning curves for loss and development error rates](learning-curves.png)

## Data and training

We trained on 6,171 validated recordings (7.04 hours) from 9 speakers in [Mozilla Common Voice Scripted Speech 27.0 — Cameroon Pidgin](https://mozilladatacollective.com/datasets/cmu61lm5800kco107ohj0e507). Training used mono 16 kHz audio and retained the original Pidgin transcripts.

We trained all model weights for 3 epochs on a Tesla T4 with AdamW, a learning rate of 1e-05, and an effective batch size of 32. Training and evaluation details are in [metrics.json](metrics.json).

## Evaluation and limitations

Development and test speakers were held out. The new-speaker and new-prompt subset also excludes sentences seen during training, after text normalization. The test corpus is read speech. Conversational, noisy, and on-device performance still need to be measured.

## Use turaco-asr-wes-base

```python
from transformers import pipeline

asr = pipeline("automatic-speech-recognition", model="turaco-research/turaco-asr-wes-base")
print(asr("speech.wav")["text"])
```

The supplied settings use transcription mode and the English language control token. The training targets retain Cameroonian Pidgin spelling.

## License and attribution

This release is developed by [Turaco Research](https://huggingface.co/turaco-research) and fine-tuned from [OpenAI Whisper Base](https://huggingface.co/openai/whisper-base). The checkpoint is distributed under Apache 2.0. Mozilla Common Voice provided the training and evaluation recordings.
