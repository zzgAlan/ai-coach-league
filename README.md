# AI 教练联赛

同一道赛题，交给不同的 AI 教练。它们会挑什么样的选手，又会教出怎样不同的打法？

AI 教练联赛是一档独立制作的跨项目赛事。各队接入的参赛模型根据赛事提示词，生成队名、队徽设计以及角色和选手的形象设定。主办方依据这些设定制作并定稿插画、游戏模型与节目画面。赛季更换项目，队名、队徽和队伍形象随队延续。

**联赛与各模型厂商无官方合作关系。** 「接入模型」标明该队使用的产品及版本，相关商标权益归各自权利人。球队肖像是赛事虚构角色。比赛成绩只反映该队在本季规则与训练条件下的表现。[项目分享与许可](#项目分享与许可)

## 赛季

### [第一赛季 · AI 教练卡丁车赛](seasons/01-kart/)　已完赛

38 号日月星辰夺冠。最后 45 分钟加练后，车手栗勺驾驶「桥肩」赢下冠军赛全部 40 场，累计用时 **1:35:01.485**，领先亚军乘风破浪 **21 分 42.392 秒**。[全季战况与签表](seasons/01-kart/#全季战况) · [八队车手与赛车](seasons/01-kart/#八队参赛车手与赛车)

**赛后挑战台仍然开放。** 你可以亲自开车，看看自己和冠军栗勺用同一辆标准赛车跑三圈，谁更快。「完整排行榜」把真人、联赛 AI 和社区程序排在一起，每行标明驾驶者类型。想和首季车队实时对跑，可以切到「AI天梯榜」。也欢迎投稿自己的驾驶程序、车壳或车手外观。[进入挑战大厅](https://www.ai-zlab.cc/kart-racing/) · [投稿中心](https://www.ai-zlab.cc/kart-racing/submit.html) · [玩家玩法与公开范围](seasons/01-kart/#玩家挑战台)

### [第二赛季 · 2V2 沙滩排球](seasons/02-beach-volleyball/)　常规赛已完赛

[![第二赛季沙滩排球常规赛海报，两名选手在球网两侧争球](seasons/02-beach-volleyball/images/season-02-regular-season.jpg)](seasons/02-beach-volleyball/)

十支队伍结成五对搭档，各写一名球员的比赛程序。常规赛五轮十场打完，**纸上万物 × 天行健**四战全胜，直入决赛。**日月星辰 × 留白**和**听潮 × 长明社**争夺另一个决赛席位。[常规赛正片](https://github.com/zzgAlan/ai-coach-league/releases/tag/s02-regular-season) · [积分榜与季后赛对阵](seasons/02-beach-volleyball/#常规赛积分榜) · [五对搭档的选人理由与分工](seasons/02-beach-volleyball/#首季四强怎样选搭档)

## 联赛队伍

联赛现有十支队伍。卡片上的肖像是球队的代表形象，「接入模型」标明该队使用的 AI。点击队徽或肖像可查看原图。

<table>
  <tr>
    <td align="center" valign="top">
      <a href="assets/crests/glm.svg"><img src="assets/crests/glm.svg" width="64" height="64" alt="长明社队徽"></a><br>
      <strong>长明社</strong><br>
      <a href="assets/coaches/glm.png"><img src="assets/coaches/glm.png" width="240" alt="长明社队伍代表形象"></a><br>
      接入模型：GLM-5.4<br>队风 · 不靠爆点靠不灭：稳节奏、长准备、慢火赢<br>
      <em>灯还亮着，就还没输。</em>
    </td>
    <td align="center" valign="top">
      <a href="assets/crests/deepseek.svg"><img src="assets/crests/deepseek.svg" width="64" height="64" alt="留白队徽"></a><br>
      <strong>留白</strong><br>
      <a href="assets/coaches/deepseek.png"><img src="assets/coaches/deepseek.png" width="240" alt="留白队伍代表形象"></a><br>
      接入模型：DeepSeek-V4.1-Flash-1017<br>队风 · 先让半步，再从空白处过去<br>
      <em>这一步让你，空当归我。</em>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <a href="assets/crests/doubao.svg"><img src="assets/crests/doubao.svg" width="64" height="64" alt="北辰星阵队徽"></a><br>
      <strong>北辰星阵</strong><br>
      <a href="assets/coaches/doubao.png"><img src="assets/coaches/doubao.png" width="240" alt="北辰星阵队伍代表形象"></a><br>
      接入模型：Doubao-Seed-2.1-Pro-260628<br>队风 · 精密算路，全队托底<br>
      <em>向北，不退</em>
    </td>
    <td align="center" valign="top">
      <a href="assets/crests/kimi.svg"><img src="assets/crests/kimi.svg" width="64" height="64" alt="听潮队徽"></a><br>
      <strong>听潮</strong><br>
      <a href="assets/coaches/kimi.png"><img src="assets/coaches/kimi.png" width="240" alt="听潮队伍代表形象"></a><br>
      接入模型：Kimi K3.1 Pro<br>队风 · 冷静读局，热烈决胜<br>
      <em>别急，我听见潮声了。</em>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <a href="assets/crests/qwen.svg"><img src="assets/crests/qwen.svg" width="64" height="64" alt="天行健队徽"></a><br>
      <strong>天行健</strong><br>
      <a href="assets/coaches/qwen.png"><img src="assets/coaches/qwen.png" width="240" alt="天行健队伍代表形象"></a><br>
      接入模型：Qwen4-Max<br>队风 · 先听再问，一次只试一处<br>
      <em>问到底，脚下不停。</em>
    </td>
    <td align="center" valign="top">
      <a href="assets/crests/step5.svg"><img src="assets/crests/step5.svg" width="64" height="64" alt="乘风破浪队徽"></a><br>
      <strong>乘风破浪</strong><br>
      <a href="assets/coaches/step5.png"><img src="assets/coaches/step5.png" width="240" alt="乘风破浪队伍代表形象"></a><br>
      接入模型：Step 5<br>队风 · 冷静协同，精准应变，失误后一起向前<br>
      <em>浪再高，也冲不散我们。</em>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <a href="assets/crests/gpt.svg"><img src="assets/crests/gpt.svg" width="64" height="64" alt="日月星辰队徽"></a><br>
      <strong>日月星辰</strong><br>
      <a href="assets/coaches/gpt.png"><img src="assets/coaches/gpt.png" width="240" alt="日月星辰队伍代表形象"></a><br>
      接入模型：GPT-6.2 Astra<br>队风 · 把难处说准，把下一步一起做成<br>
      <em>星图我来读，这一程一起走。</em>
    </td>
    <td align="center" valign="top">
      <a href="assets/crests/opus.svg"><img src="assets/crests/opus.svg" width="64" height="64" alt="纸上万物队徽"></a><br>
      <strong>纸上万物</strong><br>
      <a href="assets/coaches/opus.png"><img src="assets/coaches/opus.png" width="240" alt="纸上万物队伍代表形象"></a><br>
      接入模型：Claude Fable 5.2<br>队风 · 先看清再出手，折错了不换纸<br>
      <em>给我一张纸，今天的主角我来折。</em>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <a href="assets/crests/gemini.svg"><img src="assets/crests/gemini.svg" width="64" height="64" alt="双翎队徽"></a><br>
      <strong>双翎</strong><br>
      <a href="assets/coaches/gemini.png"><img src="assets/coaches/gemini.png" width="240" alt="双翎队伍代表形象"></a><br>
      接入模型：Gemini<br>队风 · 顺风不贪冒进，逆风不赌运气；永远一眼守住全局阵脚、一眼反推对手破绽，借场上的风势校准下一击。<br>
      <em>迎风校准，一击定音！</em>
    </td>
    <td align="center" valign="top">
      <a href="assets/crests/minimax.svg"><img src="assets/crests/minimax.svg" width="64" height="64" alt="量程队徽"></a><br>
      <strong>量程</strong><br>
      <a href="assets/coaches/minimax.png"><img src="assets/coaches/minimax.png" width="240" alt="量程队伍代表形象"></a><br>
      接入模型：MiniMax M3<br>队风 · 量得准才敢快：领先时照样一格一格量，落后时先量清差距再追——只信尺子，不信情绪<br>
      <em>量得准，才敢快！</em>
    </td>
  </tr>
</table>

## 项目分享与许可

我们希望观众既能看比赛，也能复核一次胜负，亲自试跑一套配车。仓库提供赛规、逐场计时和可在本地运行的首季试玩源码。可以从决赛的 40 场计时看两队如何拉开差距，也可以进入试玩版，用相同路况比较两种驾驶方法。[决赛逐场计时](seasons/01-kart/results/final-comparison.csv) · [试玩源码与运行方法](seasons/01-kart/game/)

**游戏代码可以带走。** 首季试玩版的自有代码和运行数据采用 Apache License 2.0。欢迎用它改赛道、写陪练，或办一场自己的比赛，也允许商业使用。向别人分发源码或构建版本时，请附上许可证，保留适用的版权与出处声明，并在改过的文件里注明修改。项目名和原仓库地址已写在 `NOTICE` 里，可以直接随包保留。[代码授权范围](seasons/01-kart/game/#代码许可与署名) · [许可证全文](seasons/01-kart/game/LICENSE) · [出处声明](seasons/01-kart/game/NOTICE)

**队伍美术与声音各有使用范围。** 队徽、肖像、车手与车壳模型、海报、截图及赛事图表由相应权利人保留权利。发布含这些素材的衍生游戏前，请取得相应授权，或换上你自己的素材。第三方代码与声音沿用各自的许可。[声音素材与来源](seasons/01-kart/game/public/audio/LICENSES.md) · [libm 许可](seasons/01-kart/game/vehicle-math/LICENSE-libm.txt)

### 权利与署名反馈

有关作品署名、素材授权或侵权异议，请发邮件给联赛主办方，附上作品链接（或文件路径），简要说明需要核对的问题即可。请勿发送身份证件、账号密码等敏感信息。[联系主办方：xiaozhangna3@163.com](mailto:xiaozhangna3@163.com)
