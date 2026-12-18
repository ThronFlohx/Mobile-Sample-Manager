Modelle für den Stem-Splitter (Ausgaben: drums, bass, other, vocals; Eingabe-Spektrogramm [1, 4, 2049, T])

scnet-t120.int8.onnx        SCNet,       T = 120 STFT-Frames (Stück 120556 Samples bei 44,1 kHz)
scnet-large-t96.int8.onnx   SCNet-large, T = 96  STFT-Frames (Stück 95980 Samples bei 44,1 kHz)

Quelle: SCNet von starrytong (https://github.com/starrytong/SCNet, MIT-Lizenz, siehe LICENSE-SCNet.txt),
als ONNX mit int8-Gewichten von huggingface.co/audiojs (scnet / scnet-large, T = 476).

Geändert für diese App: Die Segmentlänge ist von 476 auf 120 bzw. 96 Frames verkürzt, damit die Trennung auf
Handys in den Arbeitsspeicher passt. Dazu wurden nur die festen Form-Angaben (Reshape-Konstanten) und die vier
DFT-Matrizen der Fourier-Transformation über die Zeitachse neu berechnet; die gelernten Gewichte sind unverändert.
