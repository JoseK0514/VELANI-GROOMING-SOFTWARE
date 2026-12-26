import type { Language } from "./words";

/** The pages anyone can read without signing in. */
export const publicPages = ["help", "privacy", "terms"] as const;
export type PublicPageName = (typeof publicPages)[number];

/** Where help is asked for. The mailbox does not exist yet: opening it is the owner's to do before release. */
export const helpEmail = "help@velanigroom.com";

/** The language in the address, or else the first one the browser accepts. */
export function languageAsked(inAddress: string | string[] | undefined, accepted: string | null): Language {
  if (inAddress === "es" || inAddress === "en") return inAddress;
  return accepted?.trim().toLowerCase().startsWith("es") ? "es" : "en";
}

/** A paragraph, a list of points, steps in their order, or a way to a section of one of these pages. */
export type Part = string | { points: string[] } | { steps: string[] } | { see: string; page: PublicPageName; section: string };

/** The section that has an address of its own: /help#delete-account. The App Store and the emails can point at it. */
export const deletingSection = "delete-account";

export interface PublicText {
  title: string;
  /** What the page is, for a search result and under its title. */
  about: string;
  sections: { title: string; id?: string; parts: Part[] }[];
}

export const pageWords: Record<Language, { draft: string; open: string; other: string; pages: string; contact: string; write: string }> = {
  en: {
    draft: "This is a draft. A lawyer has yet to review it.",
    open: "Open PomBop",
    other: "Español",
    pages: "Pages",
    contact: "Contact",
    write: "Write to",
  },
  es: {
    draft: "Este es un borrador. Falta la revisión de un abogado.",
    open: "Abrir PomBop",
    other: "English",
    pages: "Páginas",
    contact: "Contacto",
    write: "Escriba a",
  },
};

/**
 * The whole text of each page. It says only what the app does today, so a
 * change to what the app keeps, who can see it or where it goes changes the
 * text here too. Names of buttons are written the way the app shows them.
 */
export const publicText: Record<PublicPageName, Record<Language, PublicText>> = {
  help: {
    en: {
      title: "Help",
      about: "How to do the main things in PomBop.",
      sections: [
        {
          title: "Sign in and join your salon",
          parts: [
            {
              steps: [
                "Write your email and choose Email me a code. Eight digits arrive there.",
                "Enter the code. It works for 5 minutes, and only the newest one works.",
                "If a salon invited you, accept the invitation. If you own the salon, create it.",
              ],
            },
            "If no invitation shows, ask the owner which email they invited and sign in with that one.",
            "You can also make a password in Account, under Ways to sign in. Codes keep working.",
          ],
        },
        {
          title: "If you cannot get in",
          parts: [
            {
              points: [
                "Forgot password? sends a code to your email. With it you choose a new password, and every other device is signed out.",
                "I cannot open my email asks for your emergency code. It is 20 letters and digits, and it works once. Make it beforehand, in Account, and keep it on paper.",
                "If you have neither, ask the owner of your salon to invite another email of yours.",
              ],
            },
          ],
        },
        {
          title: "Share a phone, tablet or computer at the salon",
          parts: [
            {
              steps: [
                "On that device, sign in as an owner, open More, then Shared devices, and share it.",
                "Each person signs in there once with their own email and chooses a PIN of four digits.",
                "From then on they choose their name and enter their PIN. Switch person closes what the last one had open.",
              ],
            },
            "Five wrong PINs in a row lock that person on that device for 15 minutes. If a device is lost, an owner takes it off the list in Shared devices.",
          ],
        },
        {
          title: "Get a new salon ready",
          parts: [
            {
              steps: [
                "Open More, then Hours, and set when the salon opens and how clients arrive.",
                "Open Services and prices and add at least one service with a price.",
                "Open Team and choose Invite someone for each person who works there.",
              ],
            },
            "Only an owner can do this. Until it is done, Today shows an owner what is missing.",
          ],
        },
        {
          title: "Book an appointment",
          parts: [
            {
              steps: [
                "Open Calendar and choose New appointment.",
                "Find the client, or add a new one, and choose the pet.",
                "Choose the services, the day, the groomer and the time.",
                "Choose Book.",
              ],
            },
          ],
        },
        {
          title: "Take a pet that walks in",
          parts: [
            {
              steps: [
                "Open Today and choose Book and check in.",
                "Find the client, or add a new one, and choose the pet and the services.",
                "Choose the groomer, then Book and check in.",
              ],
            },
            "If no one is free, the app offers later times today, or another day.",
          ],
        },
        {
          title: "Take a visit from arrival to ready",
          parts: [
            {
              steps: [
                "Open Today and choose the pet.",
                "When it arrives, choose Check in.",
                "Choose Confirm price and record who accepted it.",
                "Choose Start grooming when the work begins.",
                "Choose Mark ready when the pet can be picked up.",
              ],
            },
            "A pet can be checked in only on the day of its appointment.",
          ],
        },
        {
          title: "Find a visit of today",
          parts: ["Open Today and write the name of the pet or the client at the top. To find any other pet or client, open Clients."],
        },
        {
          title: "Hand over the pet and record the payment",
          parts: [
            {
              steps: [
                "Open the pet that is ready and choose to hand it over.",
                "Choose how the client paid, or Not paying now.",
                "Add a tip if there is one, and choose who picks up the pet.",
                "Confirm at the foot of the page.",
              ],
            },
            "PomBop records the payment. The money itself moves outside the app, in cash, by ATH Móvil or on your card terminal.",
          ],
        },
        {
          title: "Book the next visit",
          parts: [
            "Once the visit is completed, choose Book next visit. PomBop brings the services and the groomer of the last one and shows dates with room. Nothing is booked until you choose Book.",
          ],
        },
        {
          title: "Leave or close a salon",
          parts: [
            "To stop working at one salon and keep your account, open More, choose your name, and then Leave the salon in the options of that salon.",
            "A salon always has an owner. If you are the only one, first make someone else an owner, or close the salon. Closing takes everyone out at once and cancels the appointments. PomBop does not tell clients, so call them. It cannot be closed while a pet is there.",
            "An owner can open a closed salon again for 30 days. The appointments stay cancelled. After that, its records and files are erased.",
          ],
        },
        {
          title: "Delete your account",
          id: deletingSection,
          parts: [
            {
              steps: [
                "Sign in to PomBop on your phone or on the web.",
                "Open More, choose your name, and then Delete account.",
                "If you are the only owner of a salon, make someone else an owner or close it, in the same place.",
                "Confirm that it is you, and choose Delete my account.",
              ],
            },
            "Your sign-in, email, password, codes, PINs and sessions are erased at once, and you leave every salon. This cannot be undone.",
            "The visits, payments and signatures you recorded belong to the salon. They stay with the name the salon wrote for you.",
          ],
        },
        {
          title: "If something was not saved",
          parts: [
            "PomBop needs a connection to save. When something is not saved, the app says so, keeps what you wrote and lets you try again. Trying again does not save it twice.",
            "When a visit had already changed before a step arrived, the step waits in More, under Changes to review, for an owner or the front desk.",
          ],
        },
      ],
    },
    es: {
      title: "Ayuda",
      about: "Cómo hacer lo principal en PomBop.",
      sections: [
        {
          title: "Entrar y unirse a su salón",
          parts: [
            {
              steps: [
                "Escriba su correo y elija Recibir un código por correo. Ahí le llegan ocho dígitos.",
                "Escriba el código. Sirve por 5 minutos, y solo funciona el más reciente.",
                "Si un salón le envió una invitación, acéptela. Si el salón es suyo, créelo.",
              ],
            },
            "Si no aparece ninguna invitación, pregunte al dueño a qué correo la envió e inicie sesión con ese correo.",
            "También puede crear una contraseña en Cuenta, en Formas de iniciar sesión. Los códigos siguen sirviendo.",
          ],
        },
        {
          title: "Si no puede entrar",
          parts: [
            {
              points: [
                "¿Olvidó su contraseña? envía un código a su correo. Con él elige una contraseña nueva, y se cierra la sesión en los demás equipos.",
                "No puedo abrir mi correo pide su código de emergencia. Son 20 letras y números, y sirve una sola vez. Hágalo con tiempo, en Cuenta, y guárdelo en papel.",
                "Si no tiene ninguno de los dos, pida al dueño de su salón que invite otro correo suyo.",
              ],
            },
          ],
        },
        {
          title: "Compartir un teléfono, tableta o computadora en el salón",
          parts: [
            {
              steps: [
                "En ese equipo, inicie sesión como dueño, abra Más, luego Equipos compartidos, y compártalo.",
                "Cada persona inicia sesión ahí una vez con su propio correo y elige un PIN de cuatro dígitos.",
                "Desde entonces elige su nombre y escribe su PIN. Cambiar de persona cierra lo que la anterior tenía abierto.",
              ],
            },
            "Cinco PIN incorrectos seguidos bloquean a esa persona en ese equipo por 15 minutos. Si un equipo se pierde, un dueño lo quita de la lista en Equipos compartidos.",
          ],
        },
        {
          title: "Preparar un salón nuevo",
          parts: [
            {
              steps: [
                "Abra Más y luego Horario, e indique cuándo abre el salón y cómo llegan los clientes.",
                "Abra Servicios y precios y añada al menos un servicio con su precio.",
                "Abra Equipo y elija Invitar a alguien por cada persona que trabaja ahí.",
              ],
            },
            "Solo un dueño puede hacerlo. Mientras falte algo, Hoy se lo muestra al dueño.",
          ],
        },
        {
          title: "Reservar una cita",
          parts: [
            {
              steps: [
                "Abra Calendario y elija Nueva cita.",
                "Busque al cliente, o añada uno nuevo, y elija la mascota.",
                "Elija los servicios, el día, el groomer y la hora.",
                "Elija Reservar.",
              ],
            },
          ],
        },
        {
          title: "Recibir una mascota sin cita",
          parts: [
            {
              steps: [
                "Abra Hoy y elija Reservar y registrar llegada.",
                "Busque al cliente, o añada uno nuevo, y elija la mascota y los servicios.",
                "Elija el groomer y luego Reservar y registrar llegada.",
              ],
            },
            "Si no hay nadie libre, la app ofrece horas más tarde hoy, u otro día.",
          ],
        },
        {
          title: "Llevar una visita de la llegada a la entrega",
          parts: [
            {
              steps: [
                "Abra Hoy y elija la mascota.",
                "Cuando llegue, elija Registrar llegada.",
                "Elija Confirmar precio y anote quién lo aceptó.",
                "Elija Empezar grooming cuando comience el trabajo.",
                "Elija Marcar para recoger cuando la mascota esté lista.",
              ],
            },
            "La llegada de una mascota se registra solo el día de su cita.",
          ],
        },
        {
          title: "Buscar una visita de hoy",
          parts: ["Abra Hoy y escriba arriba el nombre de la mascota o del cliente. Para buscar cualquier otra mascota o cliente, abra Clientes."],
        },
        {
          title: "Entregar la mascota y registrar el pago",
          parts: [
            {
              steps: [
                "Abra la mascota que está para recoger y elija entregarla.",
                "Elija cómo pagó el cliente, o No paga ahora.",
                "Añada la propina si la hay y elija quién recoge la mascota.",
                "Confirme al pie de la página.",
              ],
            },
            "PomBop registra el pago. El dinero se mueve fuera de la app, en efectivo, por ATH Móvil o en su terminal de tarjetas.",
          ],
        },
        {
          title: "Reservar la próxima visita",
          parts: [
            "Cuando la visita esté completada, elija Reservar la próxima visita. PomBop trae los servicios y el groomer de la última y muestra fechas con espacio. No se reserva nada hasta que usted elija Reservar.",
          ],
        },
        {
          title: "Salir de un salón o cerrarlo",
          parts: [
            "Para dejar de trabajar en un salón y conservar su cuenta, abra Más, elija su nombre y luego Salir del salón en las opciones de ese salón.",
            "Un salón siempre tiene dueño. Si usted es el único, primero haga dueño a otra persona o cierre el salón. Al cerrarlo, todos pierden el acceso enseguida y se cancelan las citas. PomBop no avisa a los clientes, así que llámelos. No se puede cerrar mientras haya una mascota ahí.",
            "Un dueño puede volver a abrir un salón cerrado durante 30 días. Las citas siguen canceladas. Después se borran sus registros y archivos.",
          ],
        },
        {
          title: "Eliminar su cuenta",
          id: deletingSection,
          parts: [
            {
              steps: [
                "Inicie sesión en PomBop, en su teléfono o en la web.",
                "Abra Más, elija su nombre y luego Eliminar la cuenta.",
                "Si usted es el único dueño de un salón, haga dueño a otra persona o ciérrelo, en el mismo lugar.",
                "Confirme que es usted y elija Eliminar mi cuenta.",
              ],
            },
            "Su acceso, correo, contraseña, códigos, PIN y sesiones se borran enseguida, y usted sale de todos los salones. Esto no se puede deshacer.",
            "Las visitas, los pagos y las firmas que registró son del salón. Se quedan con el nombre que el salón escribió para usted.",
          ],
        },
        {
          title: "Si algo no se guardó",
          parts: [
            "PomBop necesita conexión para guardar. Cuando algo no se guarda, la app lo dice, conserva lo que usted escribió y le deja intentar de nuevo. Intentar de nuevo no lo guarda dos veces.",
            "Cuando una visita ya había cambiado antes de que llegara un paso, el paso espera en Más, en Cambios por revisar, para un dueño o recepción.",
          ],
        },
      ],
    },
  },

  privacy: {
    en: {
      title: "Privacy",
      about: "What PomBop keeps, who can see it and where it is.",
      sections: [
        {
          title: "Who this is about",
          parts: [
            "PomBop is an app for grooming salons. It keeps information about the people who work at a salon, and what the salon writes about its clients and their pets.",
            "Each salon decides what it writes about its clients. If you are a client of a salon, ask the salon first about what it has on you or your pet.",
          ],
        },
        {
          title: "What it keeps",
          parts: [
            {
              points: [
                "About people who work at a salon: name, email, language, role, shifts, days off, the services they do and their commission.",
                "About clients: names, phones, emails, language, who may pick up a pet, and their answers about messages and photos.",
                "About pets: name, kind, breed, size, coat, weight, birth date, how they like to be handled, and alerts, which can be about health.",
                "About visits: the appointment, its steps and who took each one, the price and who accepted it, who picked up the pet, notes and photos.",
                "Documents and signatures, such as vaccination records and the agreements a client signs.",
                "About payments: the amount, how it was paid, and the reference or note the salon writes.",
                "A history of changes, with who made each one and when.",
              ],
            },
            "PomBop does not ask for card numbers and does not process payments. It records what the salon says was paid.",
          ],
        },
        {
          title: "Signing in",
          parts: [
            "You sign in with a code sent to your email, with a password if you made one, or with an emergency code. PomBop keeps each of them, and your PIN, only in a form that cannot be read back.",
            "If you choose to stay signed in, that device stays open for up to 90 days, or until 30 days pass without using it. If you do not, it closes 12 hours after its last use. PomBop keeps the kind of device, such as an iPhone or a browser, and when it was last used, so you can see your devices in Account and sign out of any of them.",
            "The iPhone keeps the sign-in in its protected storage. The browser keeps it in a cookie that only PomBop uses, and also remembers small choices, such as the location you last opened.",
            "A price or a payment that was not confirmed stays on the device where you wrote it, with the name of who accepted the price, so you can finish it. PomBop stops using it after two days, and signing out erases it.",
            "A device the salon shares shows the names of its staff, and each person opens it with their own PIN. Your account cannot be opened from there.",
            "If you lock the app with Face ID, your iPhone does the checking. PomBop does not receive your face, and its server does not know that you use it.",
            "To stop people from guessing codes, PomBop counts tries by email and by network address. It keeps both only in a form that cannot be read back. A count more than a day old is deleted the next time anyone asks for a code.",
          ],
        },
        {
          title: "Who can see it",
          parts: [
            "Each salon's information is kept apart from every other salon's. Within a salon, owners and the front desk see its clients, pets and visits. A groomer sees only the pets and visits given to them.",
            "The app has no ads, no analytics and no trackers.",
          ],
        },
        {
          title: "Where it is",
          parts: [
            "Three companies run parts of PomBop, and information passes through them for that:",
            {
              points: [
                "Neon keeps the database, and the photos, documents and signatures in private storage.",
                "Vercel runs the app and its server. Like any website, it receives your network address when you use PomBop.",
                "Resend sends the emails with codes, invitations and notices about your account.",
              ],
            },
            "Photos and documents have no public address. The app opens each one with a link that stops working after 5 minutes. A photo can carry details that the camera wrote in it, such as the date or the place.",
          ],
        },
        {
          title: "The camera and your photos",
          parts: ["PomBop uses the camera only when you take a photo in it, and receives only the photos and files you choose."],
        },
        {
          title: "Messages to clients",
          parts: ["PomBop keeps each client's answer about receiving messages. It does not send messages to clients today."],
        },
        {
          title: "Correcting or erasing",
          parts: [
            "Owners and the front desk can correct a client's or a pet's information in the app. Archiving a client takes them off the list and does not erase them. The history of a visit, its payments and its signatures are added to and not rewritten.",
            "If you are a client of a salon, ask the salon to correct or erase what it has on you. If it does not answer, write to the address below.",
          ],
        },
        {
          title: "Deleting your account",
          parts: [
            "Anyone who works at a salon can delete their account in the app, without writing to anyone. The sign-in, email, password, codes, PINs and sessions are erased at once. What the person recorded stays with the salon, under the name the salon wrote.",
            { see: "How to delete your account", page: "help", section: deletingSection },
          ],
        },
        {
          title: "When a salon closes",
          parts: [
            "Everyone loses access at once. An owner can open the salon again for 30 days. After that, its clients, pets, visits, payments, photos, documents and signatures are erased.",
          ],
        },
        {
          title: "Not in this draft yet",
          parts: ["How long the law asks a salon to keep its records, the rights the law gives you, and the company responsible for PomBop will be added with the legal review."],
        },
      ],
    },
    es: {
      title: "Privacidad",
      about: "Qué guarda PomBop, quién puede verlo y dónde está.",
      sections: [
        {
          title: "De quién se trata",
          parts: [
            "PomBop es una app para salones de grooming. Guarda información de las personas que trabajan en un salón, y lo que el salón escribe sobre sus clientes y las mascotas de ellos.",
            "Cada salón decide qué escribe sobre sus clientes. Si usted es cliente de un salón, pregunte primero al salón qué tiene sobre usted o su mascota.",
          ],
        },
        {
          title: "Qué guarda",
          parts: [
            {
              points: [
                "De quienes trabajan en un salón: nombre, correo, idioma, función, turnos, días libres, los servicios que hacen y su comisión.",
                "De los clientes: nombres, teléfonos, correos, idioma, quién puede recoger a la mascota, y sus respuestas sobre mensajes y fotos.",
                "De las mascotas: nombre, especie, raza, tamaño, pelaje, peso, fecha de nacimiento, cómo prefieren que las traten, y avisos, que pueden ser de salud.",
                "De las visitas: la cita, sus pasos y quién dio cada uno, el precio y quién lo aceptó, quién recogió a la mascota, notas y fotos.",
                "Documentos y firmas, como certificados de vacunas y los acuerdos que firma el cliente.",
                "De los pagos: la cantidad, cómo se pagó, y la referencia o nota que escribe el salón.",
                "Un historial de cambios, con quién hizo cada uno y cuándo.",
              ],
            },
            "PomBop no pide números de tarjeta ni procesa pagos. Registra lo que el salón dice que se pagó.",
          ],
        },
        {
          title: "Al entrar",
          parts: [
            "Usted inicia sesión con un código que llega a su correo, con una contraseña si la creó, o con un código de emergencia. PomBop guarda cada uno, y su PIN, solo en una forma que no se puede volver a leer.",
            "Si elige mantener su sesión abierta, ese equipo sigue abierto hasta 90 días, o hasta que pasen 30 días sin usarlo. Si no, se cierra 12 horas después del último uso. PomBop guarda el tipo de equipo, como un iPhone o un navegador, y cuándo se usó por última vez, para que usted vea sus equipos en Cuenta y cierre la sesión en cualquiera de ellos.",
            "El iPhone guarda la sesión en su almacenamiento protegido. El navegador la guarda en una cookie que solo usa PomBop, y también recuerda opciones pequeñas, como el último local que usted abrió.",
            "Un precio o un pago que no se confirmó se queda en el equipo donde usted lo escribió, con el nombre de quien aceptó el precio, para que pueda terminarlo. PomBop deja de usarlo después de dos días, y al cerrar la sesión se borra.",
            "Un equipo que comparte el salón muestra los nombres de quienes trabajan ahí, y cada persona lo abre con su propio PIN. Desde ahí no se puede abrir su cuenta.",
            "Si usted protege la app con Face ID, su iPhone hace la verificación. PomBop no recibe su cara, y su servidor no sabe que usted lo usa.",
            "Para evitar que alguien adivine códigos, PomBop cuenta los intentos por correo y por dirección de red. Guarda ambos solo en una forma que no se puede volver a leer. Un conteo de más de un día se borra la próxima vez que alguien pide un código.",
          ],
        },
        {
          title: "Quién puede verlo",
          parts: [
            "La información de cada salón se guarda separada de la de los demás. Dentro de un salón, los dueños y recepción ven sus clientes, mascotas y visitas. Un groomer ve solo las mascotas y visitas que le asignan.",
            "La app no tiene anuncios, ni analíticas, ni rastreadores.",
          ],
        },
        {
          title: "Dónde está",
          parts: [
            "Tres compañías operan partes de PomBop, y para eso la información pasa por ellas:",
            {
              points: [
                "Neon guarda la base de datos, y las fotos, documentos y firmas en almacenamiento privado.",
                "Vercel opera la app y su servidor. Como cualquier página web, recibe su dirección de red cuando usted usa PomBop.",
                "Resend envía los correos con códigos, invitaciones y avisos sobre su cuenta.",
              ],
            },
            "Las fotos y los documentos no tienen una dirección pública. La app abre cada uno con un enlace que deja de funcionar a los 5 minutos. Una foto puede llevar datos que la cámara escribió en ella, como la fecha o el lugar.",
          ],
        },
        {
          title: "La cámara y sus fotos",
          parts: ["PomBop usa la cámara solo cuando usted toma una foto en la app, y recibe solo las fotos y los archivos que usted elige."],
        },
        {
          title: "Mensajes a los clientes",
          parts: ["PomBop guarda la respuesta de cada cliente sobre recibir mensajes. Hoy no envía mensajes a los clientes."],
        },
        {
          title: "Corregir o borrar",
          parts: [
            "Los dueños y recepción pueden corregir en la app la información de un cliente o una mascota. Archivar a un cliente lo saca de la lista, pero no lo borra. Al historial de una visita, sus pagos y sus firmas se les añade, pero no se reescriben.",
            "Si usted es cliente de un salón, pida al salón que corrija o borre lo que tiene sobre usted. Si no le responde, escriba a la dirección de abajo.",
          ],
        },
        {
          title: "Eliminar su cuenta",
          parts: [
            "Quien trabaja en un salón puede eliminar su cuenta en la app, sin escribirle a nadie. El acceso, el correo, la contraseña, los códigos, los PIN y las sesiones se borran enseguida. Lo que la persona registró se queda en el salón, con el nombre que el salón escribió.",
            { see: "Cómo eliminar su cuenta", page: "help", section: deletingSection },
          ],
        },
        {
          title: "Cuando un salón cierra",
          parts: [
            "Todos pierden el acceso enseguida. Un dueño puede volver a abrir el salón durante 30 días. Después se borran sus clientes, mascotas, visitas, pagos, fotos, documentos y firmas.",
          ],
        },
        {
          title: "Lo que falta en este borrador",
          parts: ["Cuánto tiempo pide la ley que un salón guarde sus registros, los derechos que le da la ley y la compañía responsable de PomBop se añadirán con la revisión legal."],
        },
      ],
    },
  },

  terms: {
    en: {
      title: "Terms",
      about: "What PomBop does, and what stays in the salon's hands.",
      sections: [
        {
          title: "What PomBop is",
          parts: ["PomBop helps a grooming salon run its day: appointments, clients and pets, the steps of each visit, and a record of what was paid."],
        },
        {
          title: "Your account",
          parts: [
            "Whoever can read your email can open your account with a code. Do not share a code, a password, your emergency code or your PIN.",
            "On a device other people use, sign out when you finish, or ask an owner to share it so that each person has a PIN.",
            "You can delete your account at any time, in the app.",
            { see: "How to delete your account", page: "help", section: deletingSection },
          ],
        },
        {
          title: "Owners and their team",
          parts: [
            "An owner creates the salon, invites the people who work there, chooses what each one does and removes them when they leave.",
            "A salon always has at least one owner. An owner can make another person an owner, or close the salon. A closed salon can be opened again for 30 days, and after that its records are erased.",
            "The salon is responsible for what its team writes, and for having its clients' permission to keep their information, their photos and their signatures.",
          ],
        },
        {
          title: "Payments",
          parts: [
            "PomBop records payments, tips, deposits and refunds. It does not charge cards, move money or hold it, and it does not work out taxes.",
            "The salon sets its prices and answers to its clients for them. Never write a card number in PomBop.",
          ],
        },
        {
          title: "Agreements your clients sign",
          parts: ["The salon writes its own agreements. PomBop keeps the text and the signature. It does not check that an agreement is valid under the law."],
        },
        {
          title: "Caring for pets",
          parts: ["Alerts and notes are what the salon's team wrote. They are not veterinary advice. Decisions about a pet are the salon's and the client's."],
        },
        {
          title: "Using it fairly",
          parts: [
            {
              points: [
                "Use PomBop only for a salon you own or work at.",
                "Do not try to see another salon's information, or to break or overload the app.",
                "Do not write anything about a client or a pet that the salon does not need.",
              ],
            },
          ],
        },
        {
          title: "When it does not work",
          parts: ["PomBop needs a connection. When something is not saved, the app says so. Keep another way to reach your clients for a day when the app or the connection fails."],
        },
        {
          title: "Not in this draft yet",
          parts: [
            "The company behind PomBop, prices, the limits of each side's responsibility and the law that applies will be added with the legal review.",
          ],
        },
      ],
    },
    es: {
      title: "Términos",
      about: "Qué hace PomBop, y qué queda en manos del salón.",
      sections: [
        {
          title: "Qué es PomBop",
          parts: ["PomBop ayuda a un salón de grooming a llevar su día: citas, clientes y mascotas, los pasos de cada visita y un registro de lo que se pagó."],
        },
        {
          title: "Su cuenta",
          parts: [
            "Quien pueda leer su correo puede abrir su cuenta con un código. No comparta un código, una contraseña, su código de emergencia ni su PIN.",
            "En un equipo que usen otras personas, cierre la sesión al terminar, o pida a un dueño que lo comparta para que cada persona tenga su PIN.",
            "Puede eliminar su cuenta en cualquier momento, en la app.",
            { see: "Cómo eliminar su cuenta", page: "help", section: deletingSection },
          ],
        },
        {
          title: "Los dueños y su equipo",
          parts: [
            "Un dueño crea el salón, invita a quienes trabajan ahí, elige qué hace cada persona y la quita cuando se va.",
            "Un salón siempre tiene al menos un dueño. Un dueño puede hacer dueño a otra persona, o cerrar el salón. Un salón cerrado se puede volver a abrir durante 30 días, y después se borran sus registros.",
            "El salón es responsable de lo que escribe su equipo, y de tener el permiso de sus clientes para guardar su información, sus fotos y sus firmas.",
          ],
        },
        {
          title: "Pagos",
          parts: [
            "PomBop registra pagos, propinas, depósitos y reembolsos. No cobra tarjetas, no mueve ni guarda dinero, y no calcula impuestos.",
            "El salón pone sus precios y responde por ellos ante sus clientes. Nunca escriba un número de tarjeta en PomBop.",
          ],
        },
        {
          title: "Los acuerdos que firman sus clientes",
          parts: ["El salón escribe sus propios acuerdos. PomBop guarda el texto y la firma. No revisa si un acuerdo es válido ante la ley."],
        },
        {
          title: "El cuidado de las mascotas",
          parts: ["Los avisos y las notas son lo que escribió el equipo del salón. No son consejo veterinario. Las decisiones sobre una mascota son del salón y del cliente."],
        },
        {
          title: "Uso correcto",
          parts: [
            {
              points: [
                "Use PomBop solo para un salón suyo o donde usted trabaje.",
                "No intente ver la información de otro salón, ni dañar o sobrecargar la app.",
                "No escriba sobre un cliente o una mascota nada que el salón no necesite.",
              ],
            },
          ],
        },
        {
          title: "Cuando no funciona",
          parts: ["PomBop necesita conexión. Cuando algo no se guarda, la app lo dice. Tenga otra forma de comunicarse con sus clientes para el día en que falle la app o la conexión."],
        },
        {
          title: "Lo que falta en este borrador",
          parts: [
            "La compañía detrás de PomBop, los precios, los límites de la responsabilidad de cada parte y la ley que aplica se añadirán con la revisión legal.",
          ],
        },
      ],
    },
  },
};
