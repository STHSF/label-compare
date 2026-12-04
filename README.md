# 机评对照

金融问答助手的机评结果左右对照页。左侧是版本一，右侧是版本二，按序号对齐。回答按 Markdown 显示，参考记录默认收起。

## 本地运行

```bash
npm install
npm run dev
```

浏览器打开 [http://127.0.0.1:47291](http://127.0.0.1:47291)。

静态包（可放到任意静态服务器的网站根目录）：

```bash
npm run build
```

构建结果在 `out/`，其中已包含 `data/prod.csv` 与 `data/test.csv`。用静态服务器打开该目录即可，例如 `npx serve out`。

## 数据

打开页面时会读取：

- `public/data/prod.csv`：版本一
- `public/data/test.csv`：版本二

也可以在页面上分别更换版本一或版本二，支持 CSV、XLSX、XLS。换完后按序号重新对齐。表头需要包含：序号、question、answer、refer、合规结论、合规原因、业务结论、业务原因、业务评分。末尾的「统计汇总」和 METADATA 不进入逐条列表，可在「汇总」里查看。

## 检查

```bash
npm test
```
