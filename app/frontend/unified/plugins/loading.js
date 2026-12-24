const loader = document.createElement("div");
Object.assign(loader.style, {
  position: "fixed",
  top: "0",
  left: "0",
  width: "100%",
  height: "100%",
  background: "#111",
  color: "white",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "2em",
  zIndex: "999999"
});

const logo = document.createElement("img");
logo.src = "/unified/images/logos/24flight.png";
logo.alt = "Logo";
logo.style.marginBottom = "20px";
logo.style.maxWidth = "200px";

const dots = document.createElement("div");
dots.style.display = "flex";
dots.style.gap = "8px";

for (let i = 0; i < 3; i++) {
  const dot = document.createElement("div");
  Object.assign(dot.style, {
    width: "10px",
    height: "10px",
    borderRadius: "50%",
    background: "white",
    animation: `bounce 1.2s infinite ease-in-out ${i * 0.2}s`
  });
  dots.appendChild(dot);
}

const styleSheet = document.createElement("style");
styleSheet.textContent = `
  @keyframes bounce {
    0%, 80%, 100% { transform: scale(0); }
    40% { transform: scale(1); }
  }
`;
document.head.appendChild(styleSheet);

loader.appendChild(logo);
loader.appendChild(dots);
document.body.appendChild(loader);

window.addEventListener("load", () => {
  loader.remove();
});