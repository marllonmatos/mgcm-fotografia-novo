document.getElementById("year").textContent = new Date().getFullYear();

const portfolioDemoImages = {
  feminino: {
    image: "https://images.pexels.com/photos/31714366/pexels-photo-31714366/free-photo-of-elegant-portrait-of-woman-in-studio.jpeg?auto=compress&dpr=1&h=750&w=1260",
    source: "https://www.pexels.com/photo/elegant-portrait-of-woman-in-studio-31714366/"
  },
  aniversario: {
    image: "https://images.pexels.com/photos/37572680/pexels-photo-37572680/free-photo-of-elegant-birthday-celebration-party-setup.jpeg?auto=compress&dpr=1&h=750&w=1260",
    source: "https://www.pexels.com/photo/elegant-birthday-celebration-party-setup-37572680/"
  },
  casamento: {
    image: "https://images.pexels.com/photos/34767566/pexels-photo-34767566/free-photo-of-elegant-wedding-portrait-of-bride-and-groom.jpeg?auto=compress&dpr=1&h=750&w=1260",
    source: "https://www.pexels.com/photo/elegant-wedding-portrait-of-bride-and-groom-34767566/"
  },
  formatura: {
    image: "https://images.pexels.com/photos/33431805/pexels-photo-33431805/free-photo-of-graduation-portrait-with-cap-and-gown-outdoors.jpeg?auto=compress&dpr=1&h=750&w=1260",
    source: "https://www.pexels.com/photo/graduation-portrait-with-cap-and-gown-outdoors-33431805/"
  },
  colacao: {
    image: "https://images.pexels.com/photos/37722624/pexels-photo-37722624/free-photo-of-university-graduation-ceremony-with-diploma.jpeg?auto=compress&dpr=1&h=750&w=1260",
    source: "https://www.pexels.com/photo/university-graduation-ceremony-with-diploma-37722624/"
  },
  corporativo: {
    image: "https://images.pexels.com/photos/29995729/pexels-photo-29995729/free-photo-of-professional-woman-in-business-attire-portrait.jpeg?auto=compress&dpr=1&h=750&w=1260",
    source: "https://www.pexels.com/photo/professional-woman-in-business-attire-portrait-29995729/"
  }
};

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
      const demo=portfolioDemoImages[card.dataset.category];
      const customImage=content.portfolioImages?.[card.dataset.category];
      const image=customImage||demo?.image;
      if(image){
        card.style.backgroundImage=
          "linear-gradient(0deg,rgba(0,0,0,.78),rgba(0,0,0,.12)),url('"+image+"')";
      }
      if(demo&&!customImage){
        card.classList.add("portfolio-demo");
        const credit=document.createElement("a");
        credit.className="portfolio-image-credit";
        credit.href=demo.source;
        credit.target="_blank";
        credit.rel="noopener noreferrer";
        credit.textContent="Foto ilustrativa · Pexels";
        credit.setAttribute("aria-label","Abrir a fonte da foto ilustrativa no Pexels");
        card.appendChild(credit);
      }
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
