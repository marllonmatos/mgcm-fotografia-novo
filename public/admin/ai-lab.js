(() => {
  const $ = (selector) => document.querySelector(selector);
  const input = $("#aiLabFiles");
  const runButton = $("#aiLabRun");
  const clearButton = $("#aiLabClear");
  const status = $("#aiLabStatus");
  const resultsRoot = $("#aiLabResults");
  if (!input || !runButton || !clearButton || !status || !resultsRoot) return;

  let faceApiPromise = null;
  let runId = 0;

  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  function loadFaceApi() {
    if (window.faceapi) return Promise.resolve(window.faceapi);
    if (faceApiPromise) return faceApiPromise;
    faceApiPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js";
      script.async = true;
      script.onload = () => window.faceapi ? resolve(window.faceapi) : reject(new Error("A biblioteca de detecção não foi carregada."));
      script.onerror = () => reject(new Error("Não foi possível carregar a biblioteca de IA. Verifique sua conexão."));
      document.head.appendChild(script);
    });
    return faceApiPromise;
  }

  async function prepareModels(api) {
    const modelUrl = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model";
    let ready = false;
    try { ready = await api.tf.setBackend("webgl"); } catch (_) {}
    if (!ready) {
      try { ready = await api.tf.setBackend("cpu"); } catch (_) {}
    }
    if (!ready) throw new Error("Este aparelho não conseguiu iniciar o mecanismo de IA.");
    await api.tf.ready();
    const jobs = [];
    if (!api.nets.tinyFaceDetector.isLoaded) jobs.push(api.nets.tinyFaceDetector.loadFromUri(modelUrl));
    if (!api.nets.ssdMobilenetv1.isLoaded) jobs.push(api.nets.ssdMobilenetv1.loadFromUri(modelUrl));
    await Promise.all(jobs);
  }

  function loadLocalImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Não foi possível abrir esta imagem."));
      };
      image.src = url;
    });
  }

  function makeAnalysisCanvas(image) {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    const scale = Math.min(1, 1600 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Não foi possível preparar a imagem.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, originalWidth: width, originalHeight: height };
  }

  async function detectFaces(api, canvas) {
    let detections = await api.detectAllFaces(
      canvas,
      new api.TinyFaceDetectorOptions({ inputSize: 608, scoreThreshold: 0.12 })
    );
    let detector = "TinyFaceDetector";
    if (!detections.length) {
      detections = await api.detectAllFaces(
        canvas,
        new api.SsdMobilenetv1Options({ minConfidence: 0.2, maxResults: 30 })
      );
      detector = "SSD MobileNet";
    }
    return { detections, detector };
  }

  function renderResult(item) {
    const smallFaces = item.faces.filter((face) => face.width < 64 || face.height < 64).length;
    const faceText = item.faces.length === 1 ? "1 rosto" : item.faces.length + " rostos";
    const quality = item.faces.length
      ? (smallFaces ? smallFaces + " rosto(s) pequeno(s)" : "sem rostos pequenos detectados")
      : "nenhum rosto localizado";
    return '<article class="application" style="grid-template-columns:minmax(0,1fr)">' +
      '<div><strong>' + escapeHtml(item.name) + '</strong>' +
      '<p>' + item.width + ' × ' + item.height + ' px · ' + faceText + '</p>' +
      '<p class="muted">' + escapeHtml(quality) + ' · ' + escapeHtml(item.detector) + ' · ' + item.elapsed.toFixed(0) + ' ms</p></div></article>';
  }

  function clearResults() {
    runId++;
    input.value = "";
    resultsRoot.replaceChildren();
    $("#aiLabStats").hidden = true;
    status.textContent = "Resultados limpos. Nenhuma imagem foi enviada ou armazenada.";
    runButton.disabled = false;
  }

  clearButton.addEventListener("click", clearResults);
  runButton.addEventListener("click", async () => {
    const files = Array.from(input.files || []).filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type));
    if (!files.length) {
      status.textContent = "Selecione pelo menos uma imagem JPG, PNG ou WebP.";
      return;
    }
    if (files.length > 30) {
      status.textContent = "Para manter o teste leve, selecione no máximo 30 imagens por vez.";
      return;
    }

    const thisRun = ++runId;
    runButton.disabled = true;
    clearButton.disabled = true;
    resultsRoot.replaceChildren();
    $("#aiLabStats").hidden = true;
    status.textContent = "Carregando mecanismo de IA e modelos de detecção...";
    const started = performance.now();
    const rows = [];
    let totalFaces = 0;

    try {
      const api = await loadFaceApi();
      await prepareModels(api);
      for (let index = 0; index < files.length; index++) {
        if (thisRun !== runId) return;
        const file = files[index];
        status.textContent = "Analisando " + (index + 1) + " de " + files.length + ": " + file.name;
        const image = await loadLocalImage(file);
        const prepared = makeAnalysisCanvas(image);
        const oneStarted = performance.now();
        const result = await detectFaces(api, prepared.canvas);
        const faces = result.detections.map((detection) => ({
          width: detection.box.width,
          height: detection.box.height,
          score: detection.score
        }));
        const row = {
          name: file.name,
          width: prepared.originalWidth,
          height: prepared.originalHeight,
          faces,
          detector: result.detector,
          elapsed: performance.now() - oneStarted
        };
        rows.push(row);
        totalFaces += faces.length;
        resultsRoot.insertAdjacentHTML("beforeend", renderResult(row));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      if (thisRun !== runId) return;
      const elapsed = performance.now() - started;
      $("#aiLabImageCount").textContent = String(rows.length);
      $("#aiLabFaceCount").textContent = String(totalFaces);
      $("#aiLabElapsed").textContent = (elapsed / 1000).toFixed(1) + "s";
      $("#aiLabStats").hidden = false;
      status.textContent = "Teste concluído. " + rows.length + " imagem(ns) analisada(s). Os resultados existem somente nesta sessão.";
    } catch (error) {
      if (thisRun === runId) status.textContent = error instanceof Error ? error.message : "Falha ao analisar as imagens.";
    } finally {
      if (thisRun === runId) {
        runButton.disabled = false;
        clearButton.disabled = false;
      }
    }
  });
})();
