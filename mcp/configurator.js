(function () {
  "use strict";
  const $ = (selector) => document.querySelector(selector);
  let state = null;
  let initialized = false;

  function api() {
    if (!window.pywebview || !window.pywebview.api) throw new Error("MCP 配置窗口尚未准备好");
    return window.pywebview.api;
  }

  function notice(message, error) {
    const node = $("#notice");
    node.textContent = message || "";
    node.className = "notice" + (error ? " error" : "");
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>\"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function render() {
    const project = state && state.project || "";
    const projectInput = $("#projectPath");
    if (document.activeElement !== projectInput) projectInput.value = project;
    $("#scanState").textContent = state ? "扫描完成" : "正在扫描…";
    $("#scanState").className = "scan-state" + (state ? " ok" : "");
    const promptNode = $("#agentPrompt");
    const copyButton = $("#copyPrompt");
    if (state) promptNode.value = state.prompt || "";
    copyButton.disabled = !state || !state.prompt;
    const grid = $("#agents");
    if (!state) { grid.className = "agents-grid empty-grid"; grid.innerHTML = '<div class="empty-state">正在扫描本机 agent…</div>'; return; }
    grid.className = "agents-grid";
    grid.innerHTML = state.agents.map((agent) => {
      const detected = agent.installed;
      const projectSupported = agent.project_supported !== false;
      const globalText = agent.global_installed ? "关闭全局" : "全局安装";
      const globalClass = agent.global_installed ? "button-danger" : "button-primary";
      const globalTitle = agent.global_installed ? "移除所有项目共用的 dbsync 全局配置，不影响其他 MCP" : "安装到该 agent 的用户配置，对所有项目生效";
      const projectText = agent.project_installed ? "已项目安装" : "项目安装";
      const globalDisabled = !agent.global_installed && !detected;
      const projectDisabled = !projectSupported || !project || agent.global_installed || agent.project_installed || !detected;
      let projectState = "未安装";
      let projectClass = "";
      if (agent.global_installed) { projectState = projectSupported ? "已全局安装，项目安装不可用" : "已全局安装"; projectClass = "installed"; }
      else if (!projectSupported) { projectState = "仅支持全局安装"; }
      else if (agent.project_installed) { projectState = "当前项目已安装"; projectClass = "installed"; }
      else if (!detected) { projectState = "未检测到客户端"; projectClass = "warn"; }
      else if (!project) { projectState = "选择项目后可安装"; }
      const target = agent.binary || agent.global_config || "未找到命令";
      return `<article class="agent-card">
        <div class="agent-head"><div class="agent-identity"><span class="agent-icon"><img src="icons/${esc(agent.id)}.svg" alt="" width="22" height="22"></span><div class="agent-name">${esc(agent.name)}</div></div><span class="agent-status ${detected ? "detected" : ""}">${detected ? "已检测" : "未检测到"}</span></div>
        <div class="agent-binary" title="${esc(target)}">${esc(target)}</div>
        <div class="install-row"><div><span class="install-label">所有项目</span><button class="button ${globalClass} install-global" data-agent="${esc(agent.id)}" data-installed="${agent.global_installed ? "1" : "0"}" title="${esc(globalTitle)}" ${globalDisabled ? "disabled" : ""}>${globalText}</button></div>
          <div><span class="install-label">当前项目</span><button class="button button-secondary install-project" data-agent="${esc(agent.id)}" ${projectDisabled ? "disabled" : ""}>${projectText}</button></div></div>
        <div class="install-state ${projectClass}">${esc(projectState)}</div>
      </article>`;
    }).join("");
    grid.querySelectorAll("button.install-global").forEach((button) => button.addEventListener("click", () => {
      if (button.dataset.installed === "1") uninstallGlobal(button.dataset.agent);
      else install(button.dataset.agent, "global");
    }));
    grid.querySelectorAll("button.install-project").forEach((button) => button.addEventListener("click", () => install(button.dataset.agent, "project")));
  }

  async function scan() {
    $("#scanState").textContent = "正在检查…";
    try { state = await api().scan($("#projectPath").value.trim()); render(); notice(""); }
    catch (error) { notice(String(error), true); }
  }

  async function install(agent, scope) {
    const scopeText = scope === "global" ? "全局配置（所有项目）" : "当前项目";
    if (!window.confirm(`确认将 dbsync 写入${scopeText}？`)) return;
    try {
      const result = await api().install(agent, scope, $("#projectPath").value);
      notice(result.msg || (result.ok ? "安装完成" : "安装失败"), !result.ok);
      if (result.state) { state = result.state; render(); }
      else await scan();
    } catch (error) { notice(String(error), true); }
  }

  async function uninstallGlobal(agentId) {
    const agent = state && state.agents.find((item) => item.id === agentId);
    const name = agent ? agent.name : agentId;
    if (!window.confirm(`确认关闭 ${name} 的 dbsync 全局配置？\n只会移除全局配置，其他 MCP 配置不会改动。`)) return;
    try {
      const result = await api().uninstall(agentId, "global", $("#projectPath").value);
      if (result.state) { state = result.state; render(); }
      else await scan();
      notice(result.msg || (result.ok ? "已关闭全局配置" : "关闭失败"), !result.ok);
    } catch (error) { notice(String(error), true); }
  }

  async function chooseProject() {
    try {
      const result = await api().choose_project();
      if (result.ok && result.path) { $("#projectPath").value = result.path; await scan(); }
      else if (!result.ok) notice(result.msg, true);
    } catch (error) { notice(String(error), true); }
  }

  async function copyPrompt() {
    const node = $("#agentPrompt");
    if (!state || !state.prompt) { notice("提示词尚未生成，请等待扫描完成", true); return; }
    node.focus();
    node.select();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(state.prompt);
      } else if (!document.execCommand("copy")) {
        throw new Error("copy failed");
      }
      notice("提示词已复制，发送给其他 agent 即可");
    } catch (error) {
      try {
        node.select();
        if (!document.execCommand("copy")) throw error;
        notice("提示词已复制，发送给其他 agent 即可");
      } catch (fallbackError) {
        notice("复制失败，请选中提示词后手动复制", true);
      }
    }
  }

  function init() {
    if (initialized) return;
    initialized = true;
    $("#refresh").addEventListener("click", scan);
    $("#copyPrompt").addEventListener("click", copyPrompt);
    $("#chooseProject").addEventListener("click", chooseProject);
    $("#clearProject").addEventListener("click", async () => { $("#projectPath").value = ""; await scan(); });
    $("#projectPath").addEventListener("change", scan);
    $("#projectPath").addEventListener("keydown", (event) => { if (event.key === "Enter") scan(); });
    scan();
  }

  window.addEventListener("pywebviewready", init);
  if (window.pywebview && window.pywebview.api) init();
})();
