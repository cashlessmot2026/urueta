// Contenido por defecto. Se reemplaza por lo que el personal guarde en Supabase (tabla site_content).
const img = (id, w = 900) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=75`;

export const seed = {
  site: {
    brand: "Urueta Dermatólogo",
    tagline: "Dermatología clínica y estética",
    heroTitle: "Tu piel en las mejores manos",
    heroText: "Consulta dermatológica presencial y virtual, procedimientos y seguimiento con especialistas que te explican cada paso.",
    heroImage: img("photo-1616394584738-fc6e612e71b9", 1100),
    heroButton: "Agendar cita",
    phone: "+57 300 000 0000",
    whatsapp: "573000000000",
    email: "contacto@urueta.co",
    address: "Dirección del consultorio, Colombia",
    hours: "Lunes a viernes 8:00 a 18:00, sábados 8:00 a 12:00",
    mapUrl: "",
    footer: "Tu piel, nuestra prioridad",
  },
  banners: [
    { id: "b1", title: "20% en tratamientos faciales", subtitle: "Válido en limpiezas y peelings seleccionados durante este mes.", image: img("photo-1570172619644-dfd03ed5d881"), button: "Reservar con descuento", action: "cita", active: true },
    { id: "b2", title: "Valoración virtual", subtitle: "Habla con un dermatólogo desde tu casa y recibe orientación profesional.", image: img("photo-1576091160550-2173dba999ef"), button: "Solicitar valoración", action: "virtual", active: true },
  ],
  procedures: [
    { id: "p1", name: "Limpieza facial profunda", description: "Retira impurezas y células muertas con un protocolo adaptado a tu tipo de piel.", image: img("photo-1570172619644-dfd03ed5d881", 700), category: "Facial", active: true },
    { id: "p2", name: "Rejuvenecimiento facial", description: "Opciones personalizadas para líneas de expresión y firmeza, tras valoración.", image: img("photo-1616394584738-fc6e612e71b9", 700), category: "Estética", active: true },
    { id: "p3", name: "Evaluación de lunares", description: "Revisión clínica de lesiones pigmentadas para detectar cambios a tiempo.", image: img("photo-1582719478250-c89cae4dc85b", 700), category: "Consulta", active: true },
    { id: "p4", name: "Tratamiento láser", description: "Tecnología para manchas, cicatrices y vello, siempre bajo indicación médica.", image: img("photo-1512290923902-8a9f81dc236c", 700), category: "Tecnología", active: true },
    { id: "p5", name: "Peeling químico", description: "Renueva la superficie de la piel y mejora textura, tono y marcas de acné.", image: img("photo-1612817288484-6f916006741a", 700), category: "Facial", active: true },
  ],
  doctors: [
    { id: "d1", name: "Dra. Ana Urueta", specialty: "Dermatóloga", credential: "Registro profesional por completar", bio: "Atención dermatológica integral.", image: img("photo-1559839734-2b71ea197ec2", 500), active: true },
    { id: "d2", name: "Dr. Carlos Méndez", specialty: "Dermatólogo", credential: "Registro profesional por completar", bio: "Consulta y cuidado especializado.", image: img("photo-1612349317150-e413f6a5b16d", 500), active: true },
    { id: "d3", name: "Dra. Laura Torres", specialty: "Dermatóloga", credential: "Registro profesional por completar", bio: "Valoración personalizada.", image: img("photo-1594824476967-48c8b964273f", 500), active: true },
  ],
  products: [
    { id: "pr1", name: "Limpiador facial", description: "Cuidado diario para piel sensible.", price: 65000, stock: 12, image: img("photo-1608248543803-ba4f8c70ae0b", 600), active: true },
    { id: "pr2", name: "Protector solar", description: "Protección amplia para uso diario.", price: 89000, stock: 2, image: img("photo-1556229010-6c3f2c9ca5f8", 600), active: true },
    { id: "pr3", name: "Crema hidratante", description: "Refuerza la barrera cutánea.", price: 72000, stock: 8, image: img("photo-1601049541289-9b1b7bbbfe19", 600), active: true },
  ],
};

// Une el contenido guardado con los valores por defecto para que nunca falten campos.
export function mergeContent(saved) {
  if (!saved || typeof saved !== "object" || !saved.site) return seed;
  return {
    site: { ...seed.site, ...saved.site },
    banners: Array.isArray(saved.banners) ? saved.banners : seed.banners,
    procedures: Array.isArray(saved.procedures) ? saved.procedures : seed.procedures,
    doctors: Array.isArray(saved.doctors) ? saved.doctors : seed.doctors,
    products: Array.isArray(saved.products) ? saved.products : seed.products,
  };
}

export const money = (n) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(Number(n || 0));

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

export const waLink = (number, text) =>
  `https://wa.me/${String(number || "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
