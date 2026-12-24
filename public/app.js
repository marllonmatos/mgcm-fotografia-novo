document.getElementById("year").textContent = new Date().getFullYear();

(async()=>{
  try{
    const response=await fetch("/api/site-content",{cache:"no-store"});
    if(!response.ok)return;
    const content=await response.json();
    if(content.backgroundImage){
      document.querySelector(".hero").style.backgroundImage=
        "linear-gradient(to bottom,rgba(21,21,21,0) 58%,#151515 100%),linear-gradient(90deg,rgba(15,15,15,.88),rgba(15,15,15,.36)),url('"+content.backgroundImage+"')";
      document.querySelector(".hero").style.backgroundSize="cover";
      document.querySelector(".hero").style.backgroundPosition="center";
    }
    document.querySelectorAll("[data-category]").forEach(card=>{
      const image=content.portfolioImages?.[card.dataset.category];
      if(image)card.style.backgroundImage=
        "linear-gradient(0deg,rgba(0,0,0,.78),rgba(0,0,0,.12)),url('"+image+"')";
    });
    if(content.instagramUrl){
      const a=document.getElementById("instagramLink");
      a.href=content.instagramUrl;
      const user=content.instagramUrl.replace(/\/$/,"").split("/").pop();
      a.querySelector("span:last-child").textContent="@"+user;
    }
    if(content.googleReviewsUrl)document.getElementById("googleLink").href=content.googleReviewsUrl;
  }catch(error){console.warn("Não foi possível carregar as personalizações do site.",error)}
})();
const clientLoginForm=document.getElementById("clientLoginForm");
if(clientLoginForm){
 clientLoginForm.addEventListener("submit",async event=>{
  event.preventDefault();
  const form=new FormData(clientLoginForm);
  const message=document.getElementById("clientLoginMessage");
  const button=clientLoginForm.querySelector("button");
  button.disabled=true;message.textContent="Verificando seu acesso...";
  try{
   const response=await fetch("/api/client/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({album:form.get("album"),password:form.get("password")})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||"Não foi possível entrar.");
   window.location.href="/galeria.html";
  }catch(error){message.textContent=error.message;button.disabled=false;}
 });
}
