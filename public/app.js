document.getElementById("year").textContent = new Date().getFullYear();

(async()=>{
  try{
    const response=await fetch("/api/site-content",{cache:"no-store"});
    if(!response.ok)return;
    const content=await response.json();
    if(content.backgroundImage){
      document.querySelector(".hero").style.backgroundImage=
        "linear-gradient(90deg,rgba(15,15,15,.88),rgba(15,15,15,.36)),url('"+content.backgroundImage+"')";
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