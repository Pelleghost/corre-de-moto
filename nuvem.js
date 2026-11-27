// Nuvem: guarda as listas do app no banco online (artifact do claude.ai).
// Fora do claude.ai não faz nada e o app segue só com o localStorage.
// Cada item vira um documento (id = item.id). O banco é a verdade: o que
// chega de lá substitui a lista local, e só as mudanças daqui sobem.
const Nuvem = (() => {
  let db = null, pronto = false;
  const listas = {};      // nome -> {pegar, trocar}
  const conhecido = {};   // nome -> Map(id -> json) do que o banco já tem
  const fila = {};        // nome -> Promise (uma escrita por vez)
  const pendentes = {};   // nome -> escritas ainda não confirmadas
  let aviso = null;

  function marca(txt, cor){
    if(!aviso){
      aviso = document.createElement("div");
      aviso.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:50;font:600 12px system-ui,sans-serif;padding:4px 9px;border-radius:99px;background:#1c2128;color:#fff;opacity:.85;pointer-events:none";
      document.body.appendChild(aviso);
    }
    aviso.textContent = txt; aviso.style.background = cor || "#1c2128";
  }
  const mapa = arr => new Map(arr.filter(x => x && x.id).map(x => [String(x.id), JSON.stringify(x)]));
  const idOk = id => /^[A-Za-z0-9_\-.~:@+]{1,200}$/.test(id) && id !== "." && id !== "..";

  async function iniciar(defs){
    Object.assign(listas, defs);
    for(const nome in defs) conhecido[nome] = mapa(defs[nome].pegar());
    if(!window.claude || !claude.use){ // versão antiga (GitHub): avisa que mudou
      const b = document.createElement("div");
      b.textContent = "Este app mudou de endereço: use o ícone novo (abre pelo claude.ai, dados online). O que lançar aqui fica só neste aparelho.";
      b.style.cssText = "background:#a11;color:#fff;font:600 15px system-ui,sans-serif;padding:12px 16px;text-align:center";
      document.body.prepend(b); return;
    }
    marca("conectando…");
    try{ db = await claude.use("db"); }catch{ db = null; }
    if(!db){ marca("sem conexão: salvo só aqui", "#9a3b00"); return; }
    let faltam = Object.keys(defs).length;
    const timer = setTimeout(() => { if(!pronto) marca("sem internet? tentando…", "#9a3b00"); }, 10000);
    for(const nome in defs){
      let primeira = true;
      db.collection(nome).onSnapshot(snap => {
        if(snap.metadata.fromCache && primeira) return;
        if(pendentes[nome] > 0) return; // ainda subindo mudanças daqui: espera o próximo
        const arr = snap.docs.map(d => ({ ...d.data(), id: d.id }));
        conhecido[nome] = mapa(arr);
        listas[nome].trocar(arr);
        if(primeira){ primeira = false; if(--faltam === 0){ pronto = true; clearTimeout(timer); marca("☁ salvo online", "#1f6f43"); } }
      }, e => marca("erro no banco: " + (e && e.code || "?"), "#a11"));
    }
  }

  function enviar(nome){
    if(!db || !listas[nome]) return;
    const atual = mapa(listas[nome].pegar()), antes = conhecido[nome] || new Map();
    const sobe = [], sai = [];
    for(const [id, js] of atual) if(antes.get(id) !== js && idOk(id)) sobe.push([id, js]);
    for(const id of antes.keys()) if(!atual.has(id) && idOk(id)) sai.push(id);
    if(!sobe.length && !sai.length) return;
    conhecido[nome] = atual;
    pendentes[nome] = (pendentes[nome] || 0) + 1;
    const col = db.collection(nome);
    fila[nome] = (fila[nome] || Promise.resolve()).then(async () => {
      try{
        for(const [id, js] of sobe) await col.doc(id).set(JSON.parse(js));
        for(const id of sai) await col.doc(id).delete();
        marca("☁ salvo online", "#1f6f43");
      }catch(e){
        marca(e && e.code === "quota_exceeded" ? "banco cheio" : "não salvou online, tente de novo", "#a11");
      }finally{ pendentes[nome]--; }
      if(pendentes[nome] === 0){ // pode ter pulado um aviso do banco: confere uma vez
        try{ const snap = await col.get(); if(pendentes[nome] === 0){ const arr = snap.docs.map(d => ({ ...d.data(), id: d.id })); conhecido[nome] = mapa(arr); listas[nome].trocar(arr); } }catch{}
      }
    });
  }
  const enviarTudo = () => { for(const nome in listas) enviar(nome); };
  return { iniciar, enviar, enviarTudo, ativo: () => !!db };
})();
