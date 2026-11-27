import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
  CalendarDays, Video, Menu, X, Phone, MapPin, Clock3, Mail, Home, Sparkles, Users,
  ShoppingBag, MessageCircle, ClipboardCheck, PhoneCall, Stethoscope, ArrowUpRight, Camera,
} from "lucide-react";
import { useHashRoute, useSiteContent, useToast } from "./hooks";
import { money, waLink } from "./content";
import { Brand, Img, Toast } from "./components/ui";
import RequestModal from "./components/RequestModal";
import ChatWidget from "./components/ChatWidget";

// Si tras un despliegue el navegador tiene un HTML viejo, el chunk antiguo ya no existe: recarga una vez.
const AdminPanel = lazy(() =>
  import("./admin/AdminPanel.jsx")
    .then((m) => { try { sessionStorage.removeItem("urueta-chunk-reload"); } catch { /* */ } return m; })
    .catch((err) => {
      let reloaded = false;
      try { reloaded = sessionStorage.getItem("urueta-chunk-reload") === "1"; sessionStorage.setItem("urueta-chunk-reload", "1"); } catch { /* */ }
      if (!reloaded) { window.location.reload(); return new Promise(() => {}); }
      throw err;
    })
);

const NAV = [
  ["Servicios", "servicios"],
  ["Cómo funciona", "proceso"],
  ["Equipo", "equipo"],
  ["Productos", "productos"],
  ["Contacto", "contacto"],
];

export function openChat(text) {
  window.dispatchEvent(new CustomEvent("urueta:chat", { detail: { text } }));
}

function availability(stock) {
  if (stock === undefined || stock === null || stock === "") return null;
  const n = Number(stock);
  if (n <= 0) return ["agotado", "Agotado"];
  if (n <= 3) return ["pocas-unidades", "Pocas unidades"];
  return ["disponible", "Disponible"];
}

function scrollToId(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export default function App() {
  const hash = useHashRoute();
  const { content, save } = useSiteContent();
  const { toast, show, hide } = useToast();
  const [request, setRequest] = useState(null); // { kind, service }
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const openRequest = useCallback((kind, service) => { setMenu(false); setRequest({ kind, service }); }, []);

  if (hash.startsWith("#/admin")) {
    return (
      <Boundary>
        <Suspense fallback={<div className="admin-loading">Cargando panel…</div>}>
          <AdminPanel content={content} save={save} />
        </Suspense>
      </Boundary>
    );
  }

  const site = content.site;
  const on = (list) => (list || []).filter((x) => x.active !== false);
  const procedures = on(content.procedures);
  const doctors = on(content.doctors);
  const products = on(content.products);
  const banners = on(content.banners);
  const wa = waLink(site.whatsapp, "Hola, quiero información sobre una cita en Urueta Dermatólogo.");

  function bannerAction(b) {
    const a = b.action || "cita";
    if (a === "cita" || a === "virtual" || a === "prevaloracion") openRequest(a);
    else if (a === "whatsapp") window.open(wa, "_blank", "noopener");
    else if (a === "chat") openChat("");
    else scrollToId(a);
  }

  function done(kind) {
    setRequest(null);
    show(kind === "prevaloracion"
      ? "Recibimos tu caso. Un dermatólogo lo revisará y te contactaremos."
      : "Solicitud enviada. Te contactaremos para confirmar la cita.");
  }

  return (
    <div className="site">
      <a className="skip" href="#main">Ir al contenido</a>
      <header className={"header" + (scrolled ? " is-scrolled" : "")}>
        <a href="#inicio" className="header__brand" aria-label="Urueta Dermatólogo, inicio"><Brand /></a>
        <nav className={"nav" + (menu ? " is-open" : "")} aria-label="Principal">
          {NAV.map(([label, id]) => <a key={id} href={"#" + id} onClick={() => setMenu(false)}>{label}</a>)}
          <a className="nav__wa" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={18} /> WhatsApp</a>
        </nav>
        <div className="header__actions">
          <button className="btn btn--primary btn--sm hide-sm" onClick={() => openRequest("cita")}><CalendarDays size={17} /> Agendar cita</button>
          <button className="icon-btn menu-btn" onClick={() => setMenu((v) => !v)} aria-label={menu ? "Cerrar menú" : "Abrir menú"} aria-expanded={menu}>
            {menu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </header>

      <main id="main">
        <Hero site={site} onBook={() => openRequest("cita")} onVirtual={() => openRequest("virtual")} />

        {banners.length > 0 && (
          <section className="promos container" aria-label="Promociones">
            {banners.map((b, i) => (
              <article key={b.id} className={"promo promo--" + (i % 2 ? "b" : "a")}>
                <div className="promo__copy">
                  <h2>{b.title}</h2>
                  <p>{b.subtitle}</p>
                  <button className="btn btn--light btn--sm" onClick={() => bannerAction(b)}>{b.button || "Ver más"}</button>
                </div>
                {b.image && <Img className="promo__img" src={b.image} alt="" />}
              </article>
            ))}
          </section>
        )}

        <section className="container" aria-label="Asistente dermatológico">
          <button className="ai-banner" onClick={() => openChat("")}>
            <span className="ai-banner__copy">
              <span className="ai-banner__badge"><Stethoscope size={16} /> Asistente dermatológico</span>
              <span className="ai-banner__title">¿Tienes una duda sobre tu piel? Pregúntale ahora</span>
              <span className="ai-banner__text">Analiza hasta 2 fotos, te orienta, recomienda productos disponibles y agenda tu cita presencial o virtual. Un dermatólogo revisa cada caso.</span>
              <span className="btn btn--light ai-banner__btn"><MessageCircle size={18} /> Hablar con el asistente</span>
            </span>
            <span className="ai-banner__demo" aria-hidden="true">
              <span className="demo-bubble demo-bubble--user"><Camera size={14} /> Me salió esta mancha hace un mes</span>
              <span className="demo-bubble">Por la foto parece una lesión pigmentada plana. Te explico qué revisar y te agendo una valoración.</span>
              <span className="demo-bubble demo-bubble--user">Sí, para el jueves en la tarde</span>
              <span className="demo-bubble demo-bubble--ok"><CalendarDays size={14} /> Solicitud de cita registrada</span>
            </span>
          </button>
        </section>

        <section className="section container" id="servicios">
          <div className="section__head">
            <h2>Procedimientos y consultas</h2>
            <p>Cada tratamiento empieza con una valoración. Te explicamos opciones, cuidados y resultados esperables antes de decidir.</p>
          </div>
          <div className="services">
            {procedures.map((p) => (
              <article key={p.id} className="service">
                <div className="service__media"><Img src={p.image} alt={p.name} />{p.category && <span className="tag">{p.category}</span>}</div>
                <div className="service__body">
                  <h3>{p.name}</h3>
                  <p>{p.description}</p>
                  <button className="text-btn" onClick={() => openRequest("prevaloracion", p.name)}>Solicitar valoración <ArrowUpRight size={16} /></button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="section section--mist" id="proceso">
          <div className="container">
            <div className="section__head">
              <h2>Cómo pedir tu atención</h2>
              <p>Tres pasos, sin filas ni llamadas en espera.</p>
            </div>
            <ol className="steps">
              <li><span className="steps__icon"><ClipboardCheck size={22} /></span><h3>Envías tu solicitud</h3><p>Eliges cita presencial, valoración virtual o nos cuentas qué notas en tu piel.</p></li>
              <li><span className="steps__icon"><PhoneCall size={22} /></span><h3>Confirmamos contigo</h3><p>Te llamamos o escribimos por WhatsApp para acordar fecha y hora.</p></li>
              <li><span className="steps__icon"><Stethoscope size={22} /></span><h3>Te atiende un especialista</h3><p>En el consultorio o por videollamada, con plan de cuidado y seguimiento.</p></li>
            </ol>
            <div className="choice">
              <button className="choice__item" onClick={() => openRequest("cita")}><CalendarDays size={26} /><span><b>Cita presencial</b><small>En el consultorio</small></span></button>
              <button className="choice__item" onClick={() => openRequest("virtual")}><Video size={26} /><span><b>Valoración virtual</b><small>Por videollamada</small></span></button>
              <button className="choice__item" onClick={() => openChat("Quiero hacer una prevaloración con fotos de mi piel")}><Camera size={26} /><span><b>Prevaloración con fotos</b><small>Con el asistente, revisada por un dermatólogo</small></span></button>
            </div>
          </div>
        </section>

        {doctors.length > 0 && (
          <section className="section container" id="equipo">
            <div className="section__head">
              <h2>Nuestro equipo</h2>
              <p>Dermatólogos que te atienden de principio a fin.</p>
            </div>
            <div className="team">
              {doctors.map((d) => (
                <article key={d.id} className="doctor">
                  <Img className="doctor__photo" src={d.image} alt={d.name} />
                  <div>
                    <h3>{d.name}</h3>
                    <p className="doctor__role">{d.specialty}</p>
                    {d.bio && <p className="doctor__bio">{d.bio}</p>}
                    {d.credential && <small>{d.credential}</small>}
                    <button className="text-btn" onClick={() => openRequest("cita", "Consulta dermatológica")}>Agendar con {d.name.split(" ").slice(0, 2).join(" ")}</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {products.length > 0 && (
          <section className="section section--skin" id="productos">
            <div className="container">
              <div className="section__head">
                <h2>Productos recomendados</h2>
                <p>Disponibles en el consultorio. Pregúntale al asistente cuál es el indicado para tu tipo de piel.</p>
                <button className="btn btn--outline btn--sm section__cta" onClick={() => openChat("¿Qué producto me recomiendas para mi tipo de piel?")}><MessageCircle size={17} /> Pedir recomendación</button>
              </div>
              <div className="products">
                {products.map((p) => (
                  <article key={p.id} className="product">
                    <Img className="product__img" src={p.image} alt={p.name} />
                    <div className="product__body">
                      <h3>{p.name}</h3>
                      <p>{p.description}</p>
                      <div className="product__foot">
                        {Number(p.price) > 0 && <strong>{money(p.price)}</strong>}
                        {availability(p.stock) && <span className={"avail avail--" + availability(p.stock)[0]}>{availability(p.stock)[1]}</span>}
                        <a className="text-btn" href={waLink(site.whatsapp, `Hola, quiero información sobre el producto: ${p.name}`)} target="_blank" rel="noreferrer">Consultar <ArrowUpRight size={16} /></a>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="section container" id="contacto">
          <div className="contact">
            <div className="contact__cta">
              <h2>Agenda tu cita hoy</h2>
              <p>Tu piel merece atención profesional y personalizada.</p>
              <div className="contact__buttons">
                <button className="btn btn--light" onClick={() => openRequest("cita")}><CalendarDays size={18} /> Reservar cita</button>
                <a className="btn btn--ghost-light" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={18} /> Escribir por WhatsApp</a>
              </div>
            </div>
            <ul className="contact__list">
              <li><Phone size={18} /><span><small>Teléfono</small><a href={"tel:" + site.phone.replace(/\s/g, "")}>{site.phone}</a></span></li>
              {site.email && <li><Mail size={18} /><span><small>Correo</small><a href={"mailto:" + site.email}>{site.email}</a></span></li>}
              <li><MapPin size={18} /><span><small>Dirección</small>{site.mapUrl ? <a href={site.mapUrl} target="_blank" rel="noreferrer">{site.address}</a> : site.address}</span></li>
              {site.hours && <li><Clock3 size={18} /><span><small>Horario</small>{site.hours}</span></li>}
            </ul>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container footer__inner">
          <Brand light />
          <p>{site.footer}</p>
          <nav className="footer__links" aria-label="Pie de página">
            {NAV.map(([l, id]) => <a key={id} href={"#" + id}>{l}</a>)}
          </nav>
          <div className="footer__legal">
            <span>© {new Date().getFullYear()} Urueta Dermatólogo</span>
            <a href="#/admin">Acceso del personal</a>
          </div>
        </div>
      </footer>

      <a className="fab fab--wa" href={wa} target="_blank" rel="noreferrer" aria-label="Escribir por WhatsApp"><WhatsAppIcon /></a>
      <ChatWidget onAction={openRequest} whatsappHref={wa} whatsapp={site.whatsapp} content={content} />

      <nav className="tabbar" aria-label="Accesos rápidos">
        <a href="#inicio"><Home size={21} /><small>Inicio</small></a>
        <a href="#servicios"><Sparkles size={21} /><small>Servicios</small></a>
        <button className="tabbar__main" onClick={() => openRequest("cita")}><CalendarDays size={22} /><small>Agendar</small></button>
        <a href="#equipo"><Users size={21} /><small>Equipo</small></a>
        <a href="#productos"><ShoppingBag size={21} /><small>Productos</small></a>
      </nav>

      {request && (
        <RequestModal
          kind={request.kind}
          service={request.service}
          procedures={procedures}
          onClose={() => setRequest(null)}
          onDone={done}
          notify={show}
        />
      )}
      <Toast toast={toast} onClose={hide} />
    </div>
  );
}

function Hero({ site, onBook, onVirtual }) {
  return (
    <section className="hero" id="inicio">
      <div className="container hero__inner">
        <div className="hero__copy">
          <p className="hero__tagline">{site.tagline}</p>
          <h1>{site.heroTitle}</h1>
          <p className="hero__text">{site.heroText}</p>
          <div className="hero__actions">
            <button className="btn btn--primary btn--lg" onClick={onBook}><CalendarDays size={19} /> {site.heroButton || "Agendar cita"}</button>
            <button className="btn btn--outline btn--lg" onClick={onVirtual}><Video size={19} /> Valoración virtual</button>
          </div>
          <button className="ai-cta" onClick={() => openChat("Quiero que valores fotos de mi piel")}>
            <span className="ai-cta__icon"><Camera size={20} /></span>
            <span><b>Envía 2 fotos de tu piel al asistente</b><small>Recibe una orientación inmediata que luego revisa un dermatólogo</small></span>
          </button>
          <ul className="hero__facts">
            <li><Stethoscope size={18} /> Atención por especialistas</li>
            <li><Video size={18} /> Presencial y virtual</li>
            {site.hours && <li><Clock3 size={18} /> {site.hours.split(",")[0]}</li>}
          </ul>
        </div>
        <FollicleFigure src={site.heroImage} />
      </div>
    </section>
  );
}

/** Figura del hero basada en el símbolo del logo: rectángulo, óvalo y el trazo del cabello. */
function FollicleFigure({ src }) {
  return (
    <figure className="follicle" aria-hidden="true">
      <svg viewBox="0 0 500 470" preserveAspectRatio="xMidYMid meet">
        <defs>
          <clipPath id="oval"><ellipse cx="250" cy="300" rx="158" ry="146" /></clipPath>
        </defs>
        <rect className="follicle__rect" x="14" y="214" width="472" height="256" />
        <ellipse cx="250" cy="300" rx="166" ry="154" fill="#fff" />
        <image href={src} x="92" y="154" width="316" height="292" clipPath="url(#oval)" preserveAspectRatio="xMidYMid slice" />
        <path className="follicle__hair-bg" d="M262 168 C 268 110, 300 52, 372 8" />
        <path className="follicle__hair" d="M262 168 C 268 110, 300 52, 372 8" pathLength="1" />
      </svg>
    </figure>
  );
}

class Boundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="admin-loading">
        <p>No se pudo cargar esta sección.</p>
        <button className="btn btn--primary btn--sm" onClick={() => window.location.reload()}>Recargar</button>
      </div>
    );
  }
}

function WhatsAppIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.7-.7 2-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3M12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4C2.7 15.6 2.2 13.8 2.2 12 2.2 6.6 6.6 2.2 12 2.2c2.6 0 5.1 1 6.9 2.9 1.8 1.8 2.9 4.3 2.9 6.9 0 5.4-4.4 9.8-9.8 9.8M20.5 3.5C18.2 1.2 15.2 0 12 0 5.4 0 0 5.4 0 12c0 2.1.6 4.2 1.6 6L0 24l6.2-1.6c1.8 1 3.8 1.5 5.8 1.5 6.6 0 12-5.4 12-12 0-3.2-1.2-6.2-3.5-8.4" />
    </svg>
  );
}
