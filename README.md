# LightColor 音乐舞台灯光预测

面向舞台灯光编排灯光师。用音乐结构、情绪和重鼓点生成灯光草案，在正面观众视角检查换色和闪烁，再微调并导出灯光时间表。

- [打开网页演示](https://lanwenxuan4528.github.io/lightcolor/) · GitHub Pages 启用后，点击「载入示例」，随后播放音频。可拖动时间轴、切换配色、调色或移动换色点。
- [下载 Windows 64 位离线版](https://github.com/lanwenxuan4528/LightColor/releases/tag/v1.0.0) · Release 发布后，解压完整目录并双击 `Start.cmd`。包内含 Python 运行时和所需模型。

## 新歌曲分析

在线演示重放示例曲的预计算结果。上传任意歌曲并识别新段落需要运行本地 Python 模型后台。请下载离线版，导入 MP3、WAV 或 FLAC。分析后也可上传 LRC 或 TXT，让歌词参与效价评分。复演时可先加载导出的时间表，再打开对应的音频。

## 技术与目录

- `backend/app` · FastAPI 服务，HTDemucs 分轨，All-In-One-Infer 与 Harmonix 八折模型识别结构，鼓轨强瞬态检测。
- `docs` · GitHub Pages 发布目录。Three.js 舞台模拟，Essentia MusiCNN 与 DEAM 情绪回归，段落情绪分类，歌词词典规则与灯光时间轴。
- `Start.cmd` · Windows 离线包启动脚本，使用包内运行时。仓库源码依赖独立的运行时和权重，完整运行请用 Release 附件。

## 示例与第三方许可

示例音乐为 Karissa Hobbs 的 [Let’s Go Fishin’](https://freemusicarchive.org/music/Karissa_Hobbs/Age_of_Flowers/09_Lets_Go_Fishin/)，由 librosa [示例库](https://librosa.org/doc/latest/recordings.html)提供。按当前示例文档标注的 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 署名，录音用于非商业演示，网页附有派生分析结果。

Three.js 许可见 `docs/LICENSE`。浏览器模型许可见 `docs/assets/models/LICENSE`。后台权重和依赖的许可见离线包内 README 和随附许可文件。Harmonix 权重按其上游许可使用。
