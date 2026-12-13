import { escapeHtml } from './html.util.js';
import type { Request } from 'express';

interface MailLocaleStrings {
  changeSubject: string;
  changeText: string;
  changeTitle: string;
  changeIntro: string;
  changeIgnore: string;
  resetButton: string;
  resetIgnore: string;
  resetIntro: string;
  resetSubject: string;
  resetText: string;
  resetTitle: string;
  verifyGreeting: string;
  verifyIgnore: string;
  verifyIntro: string;
  verifySubject: string;
  verifyText: string;
}

interface EmailContentResult {
  dir: 'ltr' | 'rtl';
  html: string;
  lang: string;
  subject: string;
  text: string;
}

const SUPPORTED_EMAIL_LANGS = new Set([
  'es', 'en', 'de', 'fr', 'it', 'pt', 'ca', 'gl', 'eu', 'nl', 'pl',
  'ru', 'ja', 'zh', 'ko', 'ar', 'hi', 'tr', 'sv', 'da', 'fi', 'cs', 'el', 'id', 'uk',
]);

const MAIL_LOCALES: Record<string, MailLocaleStrings> = {
  ar: {
    changeIgnore: 'إذا لم تطلب هذا التغيير، يرجى تأمين حسابك فوراً.',
    changeIntro: 'استخدم رمز التحقق التالي لتأكيد تغيير عنوان بريدك الإلكتروني. تنتهي صلاحية هذا الرمز خلال {minutes} دقيقة.',
    changeSubject: '{code} هو رمز تغيير البريد الإلكتروني الخاص بك في Spriteboard',
    changeText: 'رمز تغيير البريد الإلكتروني الخاص بك في Spriteboard هو: {code}. تنتهي صلاحيته خلال {minutes} دقيقة.',
    changeTitle: 'طلب تغيير البريد الإلكتروني',
    resetButton: 'إعادة تعيين كلمة المرور',
    resetIgnore: 'سينتهي هذا الرابط خلال {minutes} دقيقة. إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة بأمان.',
    resetIntro: 'تلقينا طلباً لإعادة تعيين كلمة المرور الخاصة بك. انقر على الزر أدناه لاختيار كلمة مرور جديدة:',
    resetSubject: 'إعادة تعيين كلمة مرور Spriteboard الخاصة بك',
    resetText: 'تلقينا طلباً لإعادة تعيين كلمة المرور الخاصة بك. استخدم الرابط التالي: {url}. تنتهي صلاحيته خلال {minutes} دقيقة.',
    resetTitle: 'طلب إعادة تعيين كلمة المرور',
    verifyGreeting: 'مرحباً، {username}',
    verifyIgnore: 'إذا لم تطلب رمز التحقق هذا، يمكنك تجاهل هذه الرسالة بأمان.',
    verifyIntro: 'استخدم رمز التحقق التالي لإكمال إعداد حساب Spriteboard الخاص بك. تنتهي صلاحية هذا الرمز خلال {minutes} دقيقة.',
    verifySubject: '{code} هو رمز التحقق الخاص بك في Spriteboard',
    verifyText: 'مرحباً {username}، رمز التحقق الخاص بك في Spriteboard هو: {code}. تنتهي صلاحيته خلال {minutes} دقيقة.',
  },
  ca: {
    changeIgnore: 'Si no has sol·licitat aquest canvi, protegeix el teu compte immediatament.',
    changeIntro: 'Fes servir el següent codi de verificació per autoritzar el canvi de la teva adreça electrònica. Aquest codi caduca en {minutes} minuts.',
    changeSubject: '{code} és el teu codi per canviar el correu a Spriteboard',
    changeText: 'El teu codi per canviar el correu electrònic a Spriteboard és: {code}. Caduca en {minutes} minuts.',
    changeTitle: 'Sol·licitud de canvi de correu electrònic',
    resetButton: 'Restablir contrasenya',
    resetIgnore: 'Aquest enllaç caducarà en {minutes} minuts. Si no ho has sol·licitat, pots ignorar aquest correu amb total seguretat.',
    resetIntro: 'Hem rebut una sol·licitud per restablir la teva contrasenya. Fes clic al botó següent per triar una nova contrasenya:',
    resetSubject: 'Restableix la teva contrasenya de Spriteboard',
    resetText: 'Hem rebut una sol·licitud per restablir la teva contrasenya. Fes servir aquest enllaç: {url}. Caduca en {minutes} minuts.',
    resetTitle: 'Sol·licitud de restabliment de contrasenya',
    verifyGreeting: 'Hola, {username}',
    verifyIgnore: 'Si no has sol·licitat aquest codi de verificació, pots ignorar aquest missatge.',
    verifyIntro: 'Fes servir el següent codi de verificació per completar la configuració del teu compte a Spriteboard. Aquest codi caducarà en {minutes} minuts.',
    verifySubject: '{code} és el teu codi de verificació de Spriteboard',
    verifyText: 'Hola {username}, el teu codi de verificació és: {code}. Caduca en {minutes} minuts.',
  },
  cs: {
    changeIgnore: 'Pokud jste o tuto změnu nepožádali, okamžitě zabezpečte svůj účet.',
    changeIntro: 'Pro potvrzení změny e-mailové adresy použijte následující ověřovací kód. Tento kód vyprší za {minutes} minut.',
    changeSubject: '{code} je váš kód pro změnu e-mailu v Spriteboard',
    changeText: 'Váš kód pro změnu e-mailu v Spriteboard je: {code}. Vyprší za {minutes} minut.',
    changeTitle: 'Žádost o změnu e-mailu',
    resetButton: 'Obnovit heslo',
    resetIgnore: 'Platnost tohoto odkazu vyprší za {minutes} minut. Pokud jste o to nepožádali, můžete tento e-mail bezpečně ignorovat.',
    resetIntro: 'Obdrželi jsme žádost o obnovení vašeho hesla. Kliknutím na tlačítko níže zvolíte nové heslo:',
    resetSubject: 'Obnovení hesla k účtu Spriteboard',
    resetText: 'Obdrželi jsme žádost o obnovení vašeho hesla. Použijte následující odkaz: {url}. Vyprší za {minutes} minut.',
    resetTitle: 'Žádost o obnovení hesla',
    verifyGreeting: 'Dobrý den, {username}',
    verifyIgnore: 'Pokud jste o tento ověřovací kód nepožádali, můžete tuto zprávu bezpečně ignorovat.',
    verifyIntro: 'Použijte následující ověřovací kód k dokončení nastavení účtu Spriteboard. Tento kód vyprší za {minutes} minut.',
    verifySubject: '{code} je váš ověřovací kód Spriteboard',
    verifyText: 'Dobrý den, {username}, váš ověřovací kód je: {code}. Vyprší za {minutes} minut.',
  },
  da: {
    changeIgnore: 'Hvis du ikke har anmodet om denne ændring, bedes du straks sikre din konto.',
    changeIntro: 'Brug følgende bekræftelseskode til at godkende ændringen af din e-mailadresse. Denne kode udløber om {minutes} minutter.',
    changeSubject: '{code} er din kode til ændring af e-mail på Spriteboard',
    changeText: 'Din kode til ændring af e-mail på Spriteboard er: {code}. Den udløber om {minutes} minutter.',
    changeTitle: 'Anmodning om ændring af e-mail',
    resetButton: 'Nulstil adgangskode',
    resetIgnore: 'Dette link udløber om {minutes} minutter. Hvis du ikke har anmodet om dette, kan du roligt ignorere denne e-mail.',
    resetIntro: 'Vi har modtaget en anmodning om at nulstille din adgangskode. Klik på knappen nedenfor for at vælge en ny adgangskode:',
    resetSubject: 'Nulstil din Spriteboard-adgangskode',
    resetText: 'Vi har modtaget en anmodning om at nulstille din adgangskode. Brug følgende link: {url}. Det udløber om {minutes} minutter.',
    resetTitle: 'Anmodning om nulstilling af adgangskode',
    verifyGreeting: 'Hej, {username}',
    verifyIgnore: 'Hvis du ikke har anmodet om denne bekræftelseskode, kan du roligt ignorere denne besked.',
    verifyIntro: 'Brug følgende bekræftelseskode til at fuldføre opsætningen af din Spriteboard-konto. Denne kode udløber om {minutes} minutter.',
    verifySubject: '{code} er din Spriteboard-bekræftelseskode',
    verifyText: 'Hej {username}, din bekræftelseskode er: {code}. Den udløber om {minutes} minutter.',
  },
  de: {
    changeIgnore: 'Falls Sie diese Änderung nicht angefordert haben, sichern Sie Ihr Konto bitte umgehend.',
    changeIntro: 'Verwenden Sie den folgenden Bestätigungscode, um die Änderung Ihrer E-Mail-Adresse zu autorisieren. Dieser Code läuft in {minutes} Minuten ab.',
    changeSubject: '{code} ist Ihr Code zur E-Mail-Änderung bei Spriteboard',
    changeText: 'Ihr Code zur E-Mail-Änderung bei Spriteboard lautet: {code}. Er läuft in {minutes} Minuten ab.',
    changeTitle: 'Anfrage zur E-Mail-Änderung',
    resetButton: 'Passwort zurücksetzen',
    resetIgnore: 'Dieser Link läuft in {minutes} Minuten ab. Falls Sie dies nicht angefordert haben, können Sie diese E-Mail ignorieren.',
    resetIntro: 'Wir haben eine Anfrage zum Zurücksetzen Ihres Passworts erhalten. Klicken Sie auf die Schaltfläche unten, um ein neues Passwort festzulegen:',
    resetSubject: 'Setzen Sie Ihr Spriteboard-Passwort zurück',
    resetText: 'Wir haben eine Anfrage zum Zurücksetzen Ihres Passworts erhalten. Verwenden Sie diesen Link: {url}. Er läuft in {minutes} Minuten ab.',
    resetTitle: 'Passwort zurücksetzen',
    verifyGreeting: 'Hallo, {username}',
    verifyIgnore: 'Falls Sie diesen Bestätigungscode nicht angefordert haben, können Sie diese Nachricht ignorieren.',
    verifyIntro: 'Verwenden Sie den folgenden Bestätigungscode, um die Einrichtung Ihres Spriteboard-Kontos abzuschließen. Dieser Code läuft in {minutes} Minuten ab.',
    verifySubject: '{code} ist Ihr Spriteboard-Bestätigungscode',
    verifyText: 'Hallo {username}, Ihr Bestätigungscode lautet: {code}. Er läuft in {minutes} Minuten ab.',
  },
  el: {
    changeIgnore: 'Εάν δεν ζητήσατε αυτήν την αλλαγή, ασφαλίστε αμέσως τον λογαριασμό σας.',
    changeIntro: 'Χρησιμοποιήστε τον παρακάτω κωδικό επαλήθευσης για να εγκρίνετε την αλλαγή της διεύθυνσης email σας. Αυτός ο κωδικός λήγει σε {minutes} λεπτά.',
    changeSubject: '{code} είναι ο κωδικός αλλαγής email για το Spriteboard',
    changeText: 'Ο κωδικός αλλαγής email για το Spriteboard είναι: {code}. Λήγει σε {minutes} λεπτά.',
    changeTitle: 'Αίτημα αλλαγής email',
    resetButton: 'Επαναφορά κωδικού',
    resetIgnore: 'Αυτός ο σύνδεσμος θα λήξει σε {minutes} λεπτά. Εάν δεν το ζητήσατε εσείς, μπορείτε να αγνοήσετε αυτό το email.',
    resetIntro: 'Λάβαμε ένα αίτημα επαναφοράς του κωδικού πρόσβασής σας. Κάντε κλικ στο παρακάτω κουμπί για να επιλέξετε νέο κωδικό:',
    resetSubject: 'Επαναφορά του κωδικού σας στο Spriteboard',
    resetText: 'Λάβαμε αίτημα επαναφοράς κωδικού. Χρησιμοποιήστε τον παρακάτω σύνδεσμο: {url}. Λήγει σε {minutes} λεπτά.',
    resetTitle: 'Αίτημα επαναφοράς κωδικού πρόσβασης',
    verifyGreeting: 'Γεια σας, {username}',
    verifyIgnore: 'Εάν δεν ζητήσατε αυτόν τον κωδικό επαλήθευσης, μπορείτε να αγνοήσετε αυτό το μήνυμα.',
    verifyIntro: 'Χρησιμοποιήστε τον παρακάτω κωδικό επαλήθευσης για να ολοκληρώσετε τη ρύθμιση του λογαριασμού σας στο Spriteboard. Αυτός ο κωδικός λήγει σε {minutes} λεπτά.',
    verifySubject: '{code} είναι ο κωδικός επαλήθευσης Spriteboard',
    verifyText: 'Γεια σας {username}, ο κωδικός επαλήθευσής σας είναι: {code}. Λήγει σε {minutes} λεπτά.',
  },
  en: {
    changeIgnore: 'If you did not request this change, please secure your account immediately.',
    changeIntro: 'Use the following verification code to authorize changing your email address. This code expires in {minutes} minutes.',
    changeSubject: '{code} is your email change code for Spriteboard',
    changeText: 'Your email change code for Spriteboard is: {code}. It expires in {minutes} minutes.',
    changeTitle: 'Email Change Request',
    resetButton: 'Reset Password',
    resetIgnore: 'This link will expire in {minutes} minutes. If you did not request this, you can safely ignore this email.',
    resetIntro: 'We received a request to reset your password. Click the button below to choose a new password:',
    resetSubject: 'Reset your Spriteboard password',
    resetText: 'We received a request to reset your password. Use the following link: {url}. It expires in {minutes} minutes.',
    resetTitle: 'Password Reset Request',
    verifyGreeting: 'Hello, {username}',
    verifyIgnore: 'If you did not request this verification code, you can safely ignore this message.',
    verifyIntro: 'Use the following verification code to complete your Spriteboard account setup. This code will expire in {minutes} minutes.',
    verifySubject: '{code} is your Spriteboard verification code',
    verifyText: 'Hello {username}, your verification code is: {code}. It expires in {minutes} minutes.',
  },
  es: {
    changeIgnore: 'Si no solicitaste este cambio, protege tu cuenta de inmediato.',
    changeIntro: 'Usa el siguiente código de verificación para autorizar el cambio de tu correo electrónico. Este código caduca en {minutes} minutos.',
    changeSubject: '{code} es tu código para cambiar el correo en Spriteboard',
    changeText: 'Tu código para cambiar el correo en Spriteboard es: {code}. Caduca en {minutes} minutos.',
    changeTitle: 'Solicitud de cambio de correo electrónico',
    resetButton: 'Restablecer contraseña',
    resetIgnore: 'Este enlace caducará en {minutes} minutos. Si no solicitaste este cambio, puedes ignorar este correo con seguridad.',
    resetIntro: 'Recibimos una solicitud para restablecer tu contraseña. Haz clic en el botón de abajo para elegir una nueva contraseña:',
    resetSubject: 'Restablece tu contraseña de Spriteboard',
    resetText: 'Recibimos una solicitud para restablecer tu contraseña. Usa el siguiente enlace: {url}. Caduca en {minutes} minutos.',
    resetTitle: 'Solicitud de restablecimiento de contraseña',
    verifyGreeting: 'Hola, {username}',
    verifyIgnore: 'Si no solicitaste este código de verificación, puedes ignorar este mensaje con seguridad.',
    verifyIntro: 'Usa el siguiente código de verificación para completar la configuración de tu cuenta en Spriteboard. Este código caducará en {minutes} minutos.',
    verifySubject: '{code} es tu código de verificación de Spriteboard',
    verifyText: 'Hola {username}, tu código de verificación es: {code}. Caduca en {minutes} minutos.',
  },
  eu: {
    changeIgnore: 'Aldaketa hau zuk eskatu ez baduzu, babestu zure kontua berehala.',
    changeIntro: 'Erabili honako egiaztapen-kode hau zure helbide elektronikoaren aldaketa baimentzeko. Kode hau {minutes} minututan iraungiko da.',
    changeSubject: '{code} da zure posta aldatzeko Spriteboard kodea',
    changeText: 'Zure posta elektronikoa aldatzeko Spriteboard kodea hau da: {code}. {minutes} minututan iraungiko da.',
    changeTitle: 'Posta elektronikoa aldatzeko eskaera',
    resetButton: 'Pasahitza berrezarri',
    resetIgnore: 'Esteka hau {minutes} minututan iraungiko da. Hau eskatu ez baduzu, mezu hau ezikusi dezakezu.',
    resetIntro: 'Zure pasahitza berrezartzeko eskaera jaso dugu. Sakatu beheko botoia pasahitz berria aukeratzeko:',
    resetSubject: 'Berrezarri zure Spriteboard pasahitza',
    resetText: 'Pasahitza berrezartzeko eskaera jaso dugu. Erabili esteka hau: {url}. {minutes} minututan iraungiko da.',
    resetTitle: 'Pasahitza berrezartzeko eskaera',
    verifyGreeting: 'Kaixo, {username}',
    verifyIgnore: 'Egiaztapen-kode hau eskatu ez baduzu, mezu hau lasai ezikusi dezakezu.',
    verifyIntro: 'Erabili honako egiaztapen-kode hau zure Spriteboard kontuaren konfigurazioa osatzeko. Kode hau {minutes} minututan iraungiko da.',
    verifySubject: '{code} da zure Spriteboard egiaztapen-kodea',
    verifyText: 'Kaixo {username}, zure egiaztapen-kodea hau da: {code}. {minutes} minututan iraungiko da.',
  },
  fi: {
    changeIgnore: 'Jos et pyytänyt tätä muutosta, suojaa tilisi välittömästi.',
    changeIntro: 'Käytä seuraavaa vahvistuskoodia sähköpostiosoitteesi muutoksen hyväksymiseen. Koodi vanhenee {minutes} minuutissa.',
    changeSubject: '{code} on Spriteboard-sähköpostin vaihtokoodisi',
    changeText: 'Spriteboard-sähköpostin vaihtokoodisi on: {code}. Se vanhenee {minutes} minuutissa.',
    changeTitle: 'Sähköpostiosoitteen vaihtopyyntö',
    resetButton: 'Palauta salasana',
    resetIgnore: 'Tämä linkki vanhenee {minutes} minuutissa. Jos et pyytänyt tätä, voit huoletta jättää tämän viestin huomiotta.',
    resetIntro: 'Saimme pyynnön palauttaa salasanasi. Valitse uusi salasana napsauttamalla alla olevaa painiketta:',
    resetSubject: 'Palauta Spriteboard-salasanasi',
    resetText: 'Saimme pyynnön palauttaa salasanasi. Käytä seuraavaa linkkiä: {url}. Se vanhenee {minutes} minuutissa.',
    resetTitle: 'Salasanan palautuspyyntö',
    verifyGreeting: 'Hei, {username}',
    verifyIgnore: 'Jos et pyytänyt tätä vahvistuskoodia, voit huoletta jättää tämän viestin huomiotta.',
    verifyIntro: 'Viimeistele Spriteboard-tilisi määritys seuraavalla vahvistuskoodilla. Tämä koodi vanhenee {minutes} minuutissa.',
    verifySubject: '{code} on Spriteboard-vahvistuskoodisi',
    verifyText: 'Hei {username}, vahvistuskoodisi on: {code}. Se vanhenee {minutes} minuutissa.',
  },
  fr: {
    changeIgnore: 'Si vous n’êtes pas à l’origine de cette demande, veuillez sécuriser votre compte immédiatement.',
    changeIntro: 'Utilisez le code de vérification suivant pour autoriser le changement de votre adresse e-mail. Ce code expire dans {minutes} minutes.',
    changeSubject: '{code} est votre code de changement d’e-mail pour Spriteboard',
    changeText: 'Votre code de changement d’e-mail pour Spriteboard est : {code}. Il expire dans {minutes} minutes.',
    changeTitle: 'Demande de changement d’adresse e-mail',
    resetButton: 'Réinitialiser le mot de passe',
    resetIgnore: 'Ce lien expirera dans {minutes} minutes. Si vous n’êtes pas à l’origine de cette demande, vous pouvez ignorer cet e-mail.',
    resetIntro: 'Nous avons reçu une demande de réinitialisation de votre mot de passe. Cliquez sur le bouton ci-dessous pour en choisir un nouveau :',
    resetSubject: 'Réinitialisez votre mot de passe Spriteboard',
    resetText: 'Nous avons reçu une demande de réinitialisation de mot de passe. Utilisez ce lien : {url}. Il expire dans {minutes} minutes.',
    resetTitle: 'Demande de réinitialisation de mot de passe',
    verifyGreeting: 'Bonjour, {username}',
    verifyIgnore: 'Si vous n’avez pas demandé ce code de vérification, vous pouvez ignorer ce message en toute sécurité.',
    verifyIntro: 'Utilisez le code de vérification suivant pour finaliser la configuration de votre compte Spriteboard. Ce code expirera dans {minutes} minutes.',
    verifySubject: '{code} est votre code de vérification Spriteboard',
    verifyText: 'Bonjour {username}, votre code de vérification est : {code}. Il expire dans {minutes} minutes.',
  },
  gl: {
    changeIgnore: 'Se non solicitaches este cambio, protexe a túa conta de inmediato.',
    changeIntro: 'Usa o seguinte código de verificación para autorizar o cambio do teu enderezo electrónico. Este código caduca en {minutes} minutos.',
    changeSubject: '{code} é o teu código para cambiar o correo en Spriteboard',
    changeText: 'O teu código para cambiar o correo en Spriteboard é: {code}. Caduca en {minutes} minutos.',
    changeTitle: 'Solicitude de cambio de correo electrónico',
    resetButton: 'Restablecer contrasinal',
    resetIgnore: 'Esta ligazón caducará en {minutes} minutos. Se non solicitaches isto, podes ignorar este correo.',
    resetIntro: 'Recibimos unha solicitude para restablecer o teu contrasinal. Fai clic no botón de abaixo para escoller un novo contrasinal:',
    resetSubject: 'Restablece o teu contrasinal de Spriteboard',
    resetText: 'Recibimos unha solicitude para restablecer o teu contrasinal. Usa a seguinte ligazón: {url}. Caduca en {minutes} minutos.',
    resetTitle: 'Solicitude de restablecemento de contrasinal',
    verifyGreeting: 'Ola, {username}',
    verifyIgnore: 'Se non solicitaches este código de verificación, podes ignorar esta mensaxe con seguridade.',
    verifyIntro: 'Usa o seguinte código de verificación para completar a configuración da túa conta en Spriteboard. Este código caducará en {minutes} minutos.',
    verifySubject: '{code} é o teu código de verificación de Spriteboard',
    verifyText: 'Ola {username}, o teu código de verificación é: {code}. Caduca en {minutes} minutos.',
  },
  hi: {
    changeIgnore: 'यदि आपने यह अनुरोध नहीं किया है, तो कृपया तुरंत अपना खाता सुरक्षित करें।',
    changeIntro: 'अपना ईमेल पता बदलने की पुष्टि करने के लिए नीचे दिए गए सत्यापन कोड का उपयोग करें। यह कोड {minutes} मिनट में समाप्त हो जाएगा।',
    changeSubject: '{code} आपका Spriteboard ईमेल परिवर्तन कोड है',
    changeText: 'Spriteboard के लिए आपका ईमेल परिवर्तन कोड है: {code}। यह {minutes} मिनट में समाप्त होता है।',
    changeTitle: 'ईमेल बदलने का अनुरोध',
    resetButton: 'पासवर्ड रीसेट करें',
    resetIgnore: 'यह लिंक {minutes} मिनट में समाप्त हो जाएगा। यदि आपने यह अनुरोध नहीं किया है, तो आप इस ईमेल को अनदेखा कर सकते हैं।',
    resetIntro: 'हमें आपका पासवर्ड रीसेट करने का अनुरोध प्राप्त हुआ है। नया पासवर्ड चुनने के लिए नीचे दिए गए बटन पर क्लिक करें:',
    resetSubject: 'अपना Spriteboard पासवर्ड रीसेट करें',
    resetText: 'हमें आपका पासवर्ड रीसेट करने का अनुरोध मिला है। इस लिंक का उपयोग करें: {url}। यह {minutes} मिनट में समाप्त हो जाएगा।',
    resetTitle: 'पासवर्ड रीसेट अनुरोध',
    verifyGreeting: 'नमस्ते, {username}',
    verifyIgnore: 'यदि आपने यह सत्यापन कोड नहीं मांगा है, तो आप इस संदेश को अनदेखा कर सकते हैं।',
    verifyIntro: 'अपने Spriteboard खाते का सेटअप पूरा करने के लिए निम्नलिखित सत्यापन कोड का उपयोग करें। यह कोड {minutes} मिनट में समाप्त हो जाएगा।',
    verifySubject: '{code} आपका Spriteboard सत्यापन कोड है',
    verifyText: 'नमस्ते {username}, आपका सत्यापन कोड है: {code}। यह {minutes} मिनट में समाप्त होता है।',
  },
  id: {
    changeIgnore: 'Jika Anda tidak meminta perubahan ini, segera amankan akun Anda.',
    changeIntro: 'Gunakan kode verifikasi berikut untuk mengotorisasi perubahan alamat email Anda. Kode ini berlaku selama {minutes} menit.',
    changeSubject: '{code} adalah kode ubah email Spriteboard Anda',
    changeText: 'Kode ubah email Spriteboard Anda adalah: {code}. Berlaku selama {minutes} menit.',
    changeTitle: 'Permintaan Perubahan Email',
    resetButton: 'Atur Ulang Kata Sandi',
    resetIgnore: 'Tautan ini akan kedaluwarsa dalam {minutes} menit. Jika Anda tidak memintanya, Anda dapat mengabaikan email ini.',
    resetIntro: 'Kami menerima permintaan untuk mengatur ulang kata sandi Anda. Klik tombol di bawah untuk memilih kata sandi baru:',
    resetSubject: 'Atur ulang kata sandi Spriteboard Anda',
    resetText: 'Kami menerima permintaan untuk mengatur ulang kata sandi Anda. Gunakan tautan berikut: {url}. Kedaluwarsa dalam {minutes} menit.',
    resetTitle: 'Permintaan Atur Ulang Kata Sandi',
    verifyGreeting: 'Halo, {username}',
    verifyIgnore: 'Jika Anda tidak meminta kode verifikasi ini, Anda dapat mengabaikan pesan ini.',
    verifyIntro: 'Gunakan kode verifikasi berikut untuk menyelesaikan penyiapan akun Spriteboard Anda. Kode ini berlaku selama {minutes} menit.',
    verifySubject: '{code} adalah kode verifikasi Spriteboard Anda',
    verifyText: 'Halo {username}, kode verifikasi Anda adalah: {code}. Berlaku selama {minutes} menit.',
  },
  it: {
    changeIgnore: 'Se non hai richiesto questa modifica, proteggi immediatamente il tuo account.',
    changeIntro: 'Usa il seguente codice di verifica per autorizzare la modifica del tuo indirizzo email. Questo codice scade tra {minutes} minuti.',
    changeSubject: '{code} è il tuo codice per cambiare email su Spriteboard',
    changeText: 'Il tuo codice per cambiare email su Spriteboard è: {code}. Scade tra {minutes} minuti.',
    changeTitle: 'Richiesta di modifica email',
    resetButton: 'Reimposta password',
    resetIgnore: 'Questo link scadrà tra {minutes} minuti. Se non lo hai richiesto, puoi ignorare questa email.',
    resetIntro: 'Abbiamo ricevuto una richiesta per reimpostare la tua password. Clicca sul pulsante qui sotto per sceglierne una nuova:',
    resetSubject: 'Reimposta la tua password Spriteboard',
    resetText: 'Abbiamo ricevuto una richiesta di reimpostazione della password. Usa questo link: {url}. Scade tra {minutes} minuti.',
    resetTitle: 'Richiesta di reimpostazione password',
    verifyGreeting: 'Ciao, {username}',
    verifyIgnore: 'Se non hai richiesto questo codice di verifica, puoi ignorare tranquillamente questo messaggio.',
    verifyIntro: 'Usa il seguente codice di verifica per completare la configurazione del tuo account Spriteboard. Questo codice scadrà tra {minutes} minuti.',
    verifySubject: '{code} è il tuo codice di verifica Spriteboard',
    verifyText: 'Ciao {username}, il tuo codice di verifica è: {code}. Scade tra {minutes} minuti.',
  },
  ja: {
    changeIgnore: 'この変更をリクエストしていない場合は、直ちにアカウントを保護してください。',
    changeIntro: 'メールアドレスの変更を承認するには、次の確認コードを入力してください。このコードは {minutes} 分後に期限切れになります。',
    changeSubject: '{code} は Spriteboard のメールアドレス変更コードです',
    changeText: 'Spriteboard のメールアドレス変更コード: {code}（有効期限: {minutes} 分）。',
    changeTitle: 'メールアドレス変更のリクエスト',
    resetButton: 'パスワードをリセット',
    resetIgnore: 'このリンクは {minutes} 分後に無効になります。心当たりがない場合は、このメールを無視してください。',
    resetIntro: 'パスワードのリセットリクエストを受け付けました。下のボタンをクリックして新しいパスワードを設定してください：',
    resetSubject: 'Spriteboard のパスワードをリセット',
    resetText: 'パスワードリセットのリクエストを受け付けました。次のリンクをご利用ください: {url}（有効期限: {minutes} 分）。',
    resetTitle: 'パスワードリセットのリクエスト',
    verifyGreeting: '{username} さん、こんにちは',
    verifyIgnore: 'この確認コードをリクエストしていない場合は、このメールを無視してください。',
    verifyIntro: 'Spriteboard アカウントの設定を完了するには、次の確認コードをご使用ください。このコードは {minutes} 分で期限切れになります。',
    verifySubject: '{code} は Spriteboard の確認コードです',
    verifyText: '{username} さん、確認コードは {code} です。{minutes} 分後に期限切れになります。',
  },
  ko: {
    changeIgnore: '본인이 요청하지 않은 경우 즉시 계정을 보호하세요.',
    changeIntro: '이메일 주소 변경을 승인하려면 다음 인증 코드를 사용하세요. 이 코드는 {minutes}분 후 만료됩니다.',
    changeSubject: '{code}은(는) Spriteboard 이메일 변경 코드입니다',
    changeText: 'Spriteboard 이메일 변경 코드: {code}. {minutes}분 후 만료됩니다.',
    changeTitle: '이메일 변경 요청',
    resetButton: '비밀번호 재설정',
    resetIgnore: '이 링크는 {minutes}분 후에 만료됩니다. 본인이 요청하지 않았다면 이 이메일을 무시하셔도 됩니다.',
    resetIntro: '비밀번호 재설정 요청이 접수되었습니다. 아래 버튼을 클릭하여 새 비밀번호를 설정하세요:',
    resetSubject: 'Spriteboard 비밀번호 재설정',
    resetText: '비밀번호 재설정 요청이 접수되었습니다. 다음 링크를 사용하세요: {url}. {minutes}분 후 만료됩니다.',
    resetTitle: '비밀번호 재설정 요청',
    verifyGreeting: '안녕하세요, {username}님',
    verifyIgnore: '이 인증 코드를 요청하지 않으셨다면 이 메시지를 무시하셔도 됩니다.',
    verifyIntro: 'Spriteboard 계정 설정을 완료하려면 다음 인증 코드를 입력하세요. 이 코드는 {minutes}분 후 만료됩니다.',
    verifySubject: '{code}은(는) Spriteboard 인증 코드입니다',
    verifyText: '안녕하세요 {username}님, 인증 코드는 {code}입니다. {minutes}분 후 만료됩니다.',
  },
  nl: {
    changeIgnore: 'Als u deze wijziging niet hebt aangevraagd, beveilig uw account dan onmiddellijk.',
    changeIntro: 'Gebruik de volgende verificatiecode om het wijzigen van uw e-mailadres te bevestigen. Deze code verloopt over {minutes} minuten.',
    changeSubject: '{code} is uw code voor e-mailwijziging bij Spriteboard',
    changeText: 'Uw code voor e-mailwijziging bij Spriteboard is: {code}. Deze verloopt over {minutes} minuten.',
    changeTitle: 'Verzoek tot e-mailwijziging',
    resetButton: 'Wachtwoord opnieuw instellen',
    resetIgnore: 'Deze link verloopt over {minutes} minuten. Als u dit niet hebt aangevraagd, kunt u deze e-mail negeren.',
    resetIntro: 'We hebben een verzoek ontvangen om uw wachtwoord opnieuw in te stellen. Klik op de onderstaande knop om een nieuw wachtwoord te kiezen:',
    resetSubject: 'Stel uw Spriteboard-wachtwoord opnieuw in',
    resetText: 'We hebben een verzoek ontvangen om uw wachtwoord opnieuw in te stellen. Gebruik deze link: {url}. Deze verloopt over {minutes} minuten.',
    resetTitle: 'Verzoek om wachtwoord te resetten',
    verifyGreeting: 'Hallo, {username}',
    verifyIgnore: 'Als u deze verificatiecode niet hebt aangevraagd, kunt u dit bericht veilig negeren.',
    verifyIntro: 'Gebruik de volgende verificatiecode om de configuratie van uw Spriteboard-account te voltooien. Deze code verloopt over {minutes} minuten.',
    verifySubject: '{code} is uw Spriteboard-verificatiecode',
    verifyText: 'Hallo {username}, uw verificatiecode is: {code}. Deze verloopt over {minutes} minuten.',
  },
  pl: {
    changeIgnore: 'Jeśli nie prosiłeś o tę zmianę, natychmiast zabezpiecz swoje konto.',
    changeIntro: 'Użyj poniższego kodu weryfikacyjnego, aby potwierdzić zmianę adresu e-mail. Ten kod wygasa za {minutes} minut.',
    changeSubject: '{code} to Twój kod zmiany adresu e-mail w Spriteboard',
    changeText: 'Twój kod zmiany adresu e-mail w Spriteboard to: {code}. Wygasa za {minutes} minut.',
    changeTitle: 'Prośba o zmianę adresu e-mail',
    resetButton: 'Zresetuj hasło',
    resetIgnore: 'Ten link wygaśnie za {minutes} minut. Jeśli nie wysyłałeś tej prośby, możesz zignorować tę wiadomość.',
    resetIntro: 'Otrzymaliśmy prośbę o zresetowanie Twojego hasła. Kliknij poniższy przycisk, aby ustawić nowe hasło:',
    resetSubject: 'Zresetuj swoje hasło w Spriteboard',
    resetText: 'Otrzymaliśmy prośbę o zresetowanie hasła. Użyj tego linku: {url}. Wygasa za {minutes} minut.',
    resetTitle: 'Prośba o reset hasła',
    verifyGreeting: 'Cześć, {username}',
    verifyIgnore: 'Jeśli nie prosiłeś o ten kod weryfikacyjny, możesz bezpiecznie zignorować tę wiadomość.',
    verifyIntro: 'Użyj poniższego kodu weryfikacyjnego, aby dokończyć konfigurację konta Spriteboard. Kod wygaśnie za {minutes} minut.',
    verifySubject: '{code} to Twój kod weryfikacyjny Spriteboard',
    verifyText: 'Cześć {username}, Twój kod weryfikacyjny to: {code}. Wygasa za {minutes} minut.',
  },
  pt: {
    changeIgnore: 'Se você não solicitou esta alteração, proteja sua conta imediatamente.',
    changeIntro: 'Use o seguinte código de verificação para autorizar a alteração do seu e-mail. Este código expira em {minutes} minutos.',
    changeSubject: '{code} é o seu código para alterar o e-mail no Spriteboard',
    changeText: 'Seu código para alterar o e-mail no Spriteboard é: {code}. Expira em {minutes} minutos.',
    changeTitle: 'Solicitação de alteração de e-mail',
    resetButton: 'Redefinir senha',
    resetIgnore: 'Este link expirará em {minutes} minutos. Se você não solicitou isso, pode ignorar este e-mail com segurança.',
    resetIntro: 'Recebemos uma solicitação para redefinir sua senha. Clique no botão abaixo para escolher uma nova senha:',
    resetSubject: 'Redefina sua senha do Spriteboard',
    resetText: 'Recebemos uma solicitação para redefinir sua senha. Use o link a seguir: {url}. Ele expira em {minutes} minutos.',
    resetTitle: 'Solicitação de redefinição de senha',
    verifyGreeting: 'Olá, {username}',
    verifyIgnore: 'Se você não solicitou este código de verificação, pode ignorar esta mensagem com segurança.',
    verifyIntro: 'Use o seguinte código de verificação para concluir a configuração da sua conta Spriteboard. Este código expirará em {minutes} minutos.',
    verifySubject: '{code} é o seu código de verificação do Spriteboard',
    verifyText: 'Olá {username}, seu código de verificação é: {code}. Expira em {minutes} minutos.',
  },
  ru: {
    changeIgnore: 'Если вы не запрашивали это изменение, немедленно защитите свой аккаунт.',
    changeIntro: 'Используйте следующий код подтверждения для смены адреса электронной почты. Срок действия кода истекает через {minutes} мин.',
    changeSubject: '{code} — ваш код для смены email в Spriteboard',
    changeText: 'Ваш код для смены email в Spriteboard: {code}. Срок действия — {minutes} минут.',
    changeTitle: 'Запрос на смену email',
    resetButton: 'Сбросить пароль',
    resetIgnore: 'Срок действия этой ссылки истекает через {minutes} мин. Если вы не запрашивали сброс, просто проигнорируйте это письмо.',
    resetIntro: 'Мы получили запрос на сброс вашего пароля. Нажмите кнопку ниже, чтобы задать новый пароль:',
    resetSubject: 'Сброс пароля Spriteboard',
    resetText: 'Мы получили запрос на сброс вашего пароля. Перейдите по ссылке: {url}. Срок действия — {minutes} минут.',
    resetTitle: 'Запрос на сброс пароля',
    verifyGreeting: 'Здравствуйте, {username}',
    verifyIgnore: 'Если вы не запрашивали этот код подтверждения, просто проигнорируйте это сообщение.',
    verifyIntro: 'Используйте следующий код подтверждения для завершения настройки аккаунта Spriteboard. Код действителен {minutes} минут.',
    verifySubject: '{code} — ваш код подтверждения Spriteboard',
    verifyText: 'Здравствуйте, {username}! Ваш код подтверждения: {code}. Он истекает через {minutes} минут.',
  },
  sv: {
    changeIgnore: 'Om du inte begärde den här ändringen bör du omedelbart säkra ditt konto.',
    changeIntro: 'Använd följande verifieringskod för att godkänna ändring av din e-postadress. Koden gäller i {minutes} minuter.',
    changeSubject: '{code} är din kod för att byta e-post på Spriteboard',
    changeText: 'Din kod för att byta e-post på Spriteboard är: {code}. Den gäller i {minutes} minuter.',
    changeTitle: 'Begäran om e-postbyte',
    resetButton: 'Återställ lösenord',
    resetIgnore: 'Den här länken slutar gälla om {minutes} minuter. Om du inte begärde detta kan du ignorera mejlet.',
    resetIntro: 'Vi har fått en begäran om att återställa ditt lösenord. Klicka på knappen nedan för att välja ett nytt lösenord:',
    resetSubject: 'Återställ ditt Spriteboard-lösenord',
    resetText: 'Vi har fått en begäran om att återställa ditt lösenord. Använd denna länk: {url}. Den gäller i {minutes} minuter.',
    resetTitle: 'Begäran om lösenordsåterställning',
    verifyGreeting: 'Hej, {username}',
    verifyIgnore: 'Om du inte begärde den här verifieringskoden kan du ignorera detta meddelande.',
    verifyIntro: 'Använd följande verifieringskod för att slutföra konfigureringen av ditt Spriteboard-konto. Koden gäller i {minutes} minuter.',
    verifySubject: '{code} är din verifieringskod för Spriteboard',
    verifyText: 'Hej {username}, din verifieringskod är: {code}. Den gäller i {minutes} minuter.',
  },
  tr: {
    changeIgnore: 'Bu değişikliği siz talep etmediyseniz lütfen hesabınızı hemen güvenceye alın.',
    changeIntro: 'E-posta adresinizi değiştirmeyi onaylamak için aşağıdaki doğrulama kodunu kullanın. Bu kod {minutes} dakika içinde geçerliliğini yitirir.',
    changeSubject: '{code} Spriteboard e-posta değişiklik kodunuzdur',
    changeText: 'Spriteboard e-posta değişiklik kodunuz: {code}. {minutes} dakika içinde sona erer.',
    changeTitle: 'E-posta Değişikliği Talebi',
    resetButton: 'Şifreyi Sıfırla',
    resetIgnore: 'Bu bağlantının süresi {minutes} dakika içinde dolacaktır. Bu talebi siz yapmadıysanız bu e-postayı yok sayabilirsiniz.',
    resetIntro: 'Şifrenizi sıfırlamak için bir talep aldık. Yeni bir şifre seçmek için aşağıdaki düğmeye tıklayın:',
    resetSubject: 'Spriteboard şifrenizi sıfırlayın',
    resetText: 'Şifrenizi sıfırlamak için bir talep aldık. Şu bağlantıyı kullanın: {url}. {minutes} dakika içinde sona erer.',
    resetTitle: 'Şifre Sıfırlama Talebi',
    verifyGreeting: 'Merhaba, {username}',
    verifyIgnore: 'Bu doğrulama kodunu siz talep etmediyseniz bu mesajı güvenle yok sayabilirsiniz.',
    verifyIntro: 'Spriteboard hesap kurulumunuzu tamamlamak için aşağıdaki doğrulama kodunu kullanın. Bu kod {minutes} dakika içinde sona erecektir.',
    verifySubject: '{code} Spriteboard doğrulama kodunuzdur',
    verifyText: 'Merhaba {username}, doğrulama kodunuz: {code}. {minutes} dakika içinde sona erer.',
  },
  uk: {
    changeIgnore: 'Якщо ви не надсилали цей запит, негайно захистіть свій обліковий запис.',
    changeIntro: 'Використовуйте наведений нижче код підтвердження, щоб дозволити зміну вашої електронної адреси. Код дійсний протягом {minutes} хвилин.',
    changeSubject: '{code} — ваш код зміни email у Spriteboard',
    changeText: 'Ваш код зміни email у Spriteboard: {code}. Він діє протягом {minutes} хвилин.',
    changeTitle: 'Запит на зміну електронної адреси',
    resetButton: 'Скинути пароль',
    resetIgnore: 'Термін дії цього посилання закінчиться через {minutes} хвилин. Якщо ви не робили цей запит, просто проігноруйте лист.',
    resetIntro: 'Ми отримали запит на скидання вашого пароля. Натисніть кнопку нижче, щоб вибрати новий пароль:',
    resetSubject: 'Скиньте ваш пароль Spriteboard',
    resetText: 'Ми отримали запит на скидання пароля. Скористайтеся цим посиланням: {url}. Воно дійсне протягом {minutes} хвилин.',
    resetTitle: 'Запит на скидання пароля',
    verifyGreeting: 'Вітаємо, {username}',
    verifyIgnore: 'Якщо ви не запитували цей код підтвердження, можете безпечно проігнорувати це повідомлення.',
    verifyIntro: 'Використовуйте наведений нижче код підтвердження, щоб завершити налаштування облікового запису Spriteboard. Код діє {minutes} хвилин.',
    verifySubject: '{code} — ваш код підтвердження Spriteboard',
    verifyText: 'Вітаємо, {username}! Ваш код підтвердження: {code}. Він дійсний протягом {minutes} хвилин.',
  },
  zh: {
    changeIgnore: '如果您未请求此更改，请立即保护您的账户安全。',
    changeIntro: '请使用以下验证码授权更改您的电子邮箱地址。该验证码将在 {minutes} 分钟后失效。',
    changeSubject: '{code} 是您的 Spriteboard 邮箱变更验证码',
    changeText: '您的 Spriteboard 邮箱变更验证码为：{code}。将在 {minutes} 分钟后失效。',
    changeTitle: '电子邮箱变更请求',
    resetButton: '重置密码',
    resetIgnore: '此链接将在 {minutes} 分钟后失效。如果您未发起此请求，可以安全地忽略此邮件。',
    resetIntro: '我们收到了重置您密码的请求。请点击下方按钮设置新密码：',
    resetSubject: '重置您的 Spriteboard 密码',
    resetText: '我们收到了重置密码的请求。请使用以下链接：{url}。将在 {minutes} 分钟后失效。',
    resetTitle: '密码重置请求',
    verifyGreeting: '您好，{username}',
    verifyIgnore: '如果您未请求此验证码，可以安全地忽略此邮件。',
    verifyIntro: '请使用以下验证码完成您的 Spriteboard 账户设置。此验证码将在 {minutes} 分钟后失效。',
    verifySubject: '{code} 是您的 Spriteboard 验证码',
    verifyText: '您好 {username}，您的验证码是：{code}。将在 {minutes} 分钟后失效。',
  },
};

function normalizeEmailLanguage(lang?: string | null, fallback = 'es'): string {
  const cleanFallback = SUPPORTED_EMAIL_LANGS.has(fallback) ? fallback : 'es';
  if (!lang || typeof lang !== 'string') return cleanFallback;
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_EMAIL_LANGS.has(base) ? base : cleanFallback;
}

function getEmailDirection(lang: string): 'ltr' | 'rtl' {
  return normalizeEmailLanguage(lang) === 'ar' ? 'rtl' : 'ltr';
}

function formatTemplate(template: string, vars: Record<string, string | number>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return out;
}

function extractLangFromReferer(referer?: string): string | null {
  if (!referer || typeof referer !== 'string') return null;
  try {
    const parsed = new URL(referer);
    const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0]?.toLowerCase();
    if (seg && SUPPORTED_EMAIL_LANGS.has(seg)) {
      return seg;
    }
  } catch {}
  return null;
}

function extractLangFromAcceptHeader(acceptLang?: string): string | null {
  if (!acceptLang || typeof acceptLang !== 'string') return null;
  const preferred = acceptLang
    .split(',')
    .map((part) => {
      const [code, qVal] = part.trim().split(';q=');
      return {
        code: code.trim().slice(0, 2).toLowerCase(),
        q: qVal ? parseFloat(qVal) : 1.0,
      };
    })
    .sort((a, b) => b.q - a.q);

  for (const item of preferred) {
    if (SUPPORTED_EMAIL_LANGS.has(item.code)) {
      return item.code;
    }
  }
  return null;
}

function resolveRequestLanguage(req: Request, preferredLang?: string | null, fallback = 'es'): string {
  if (preferredLang) {
    const normalizedPref = normalizeEmailLanguage(preferredLang, '');
    if (normalizedPref && SUPPORTED_EMAIL_LANGS.has(normalizedPref)) {
      return normalizedPref;
    }
  }

  const headerLang = req.headers['x-app-language'];
  const headerStr = Array.isArray(headerLang) ? headerLang[0] : headerLang;
  if (headerStr) {
    const candidate = headerStr.trim().toLowerCase().split(/[-_]/)[0];
    if (SUPPORTED_EMAIL_LANGS.has(candidate)) {
      return candidate;
    }
  }

  const cookieLang = req.cookies?.app_language;
  if (typeof cookieLang === 'string') {
    const candidate = cookieLang.trim().toLowerCase().split(/[-_]/)[0];
    if (SUPPORTED_EMAIL_LANGS.has(candidate)) {
      return candidate;
    }
  }

  const refLang = extractLangFromReferer(typeof req.headers.referer === 'string' ? req.headers.referer : undefined);
  if (refLang) {
    return refLang;
  }

  const acceptLang = extractLangFromAcceptHeader(typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : undefined);
  if (acceptLang) {
    return acceptLang;
  }

  return normalizeEmailLanguage(fallback, 'es');
}

function buildVerificationEmailContent(
  lang: string,
  params: { code: string; expiresMinutes: number; username: string }
): EmailContentResult {
  const normalizedLang = normalizeEmailLanguage(lang, 'es');
  const dir = getEmailDirection(normalizedLang);
  const copy = MAIL_LOCALES[normalizedLang] || MAIL_LOCALES.es;
  const safeUsername = escapeHtml(params.username);
  const safeCode = escapeHtml(params.code);

  const subject = formatTemplate(copy.verifySubject, { code: params.code });
  const greetingHtml = formatTemplate(copy.verifyGreeting, { username: safeUsername });
  const introHtml = formatTemplate(copy.verifyIntro, { minutes: params.expiresMinutes });
  const text = formatTemplate(copy.verifyText, {
    code: params.code,
    minutes: params.expiresMinutes,
    username: params.username,
  });

  const html = `
<!DOCTYPE html>
<html lang="${normalizedLang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; direction: ${dir}; }
    .card { background: #ffffff; max-width: 480px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; text-align: ${dir === 'rtl' ? 'right' : 'left'}; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 12px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 24px; }
    .code-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #111827; font-family: monospace; margin: 24px 0; direction: ltr; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${greetingHtml}</h1>
    <p class="subtitle">${introHtml}</p>
    <div class="code-box">${safeCode}</div>
    <p class="subtitle">${escapeHtml(copy.verifyIgnore)}</p>
    <div class="footer">Spriteboard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  return { dir, html, lang: normalizedLang, subject, text };
}

function buildPasswordResetEmailContent(
  lang: string,
  params: { expiresMinutes: number; resetUrl: string }
): EmailContentResult {
  const normalizedLang = normalizeEmailLanguage(lang, 'es');
  const dir = getEmailDirection(normalizedLang);
  const copy = MAIL_LOCALES[normalizedLang] || MAIL_LOCALES.es;
  const safeResetUrl = escapeHtml(params.resetUrl);

  const subject = copy.resetSubject;
  const ignoreHtml = formatTemplate(copy.resetIgnore, { minutes: params.expiresMinutes });
  const text = formatTemplate(copy.resetText, {
    minutes: params.expiresMinutes,
    url: params.resetUrl,
  });

  const html = `
<!DOCTYPE html>
<html lang="${normalizedLang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; direction: ${dir}; }
    .card { background: #ffffff; max-width: 480px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; text-align: ${dir === 'rtl' ? 'right' : 'left'}; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 12px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 24px; }
    .btn { display: inline-block; background-color: #000000; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 12px; font-weight: 600; font-size: 14px; text-align: center; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${escapeHtml(copy.resetTitle)}</h1>
    <p class="subtitle">${escapeHtml(copy.resetIntro)}</p>
    <div style="text-align: center; margin: 28px 0;">
      <a href="${safeResetUrl}" class="btn">${escapeHtml(copy.resetButton)}</a>
    </div>
    <p class="subtitle">${ignoreHtml}</p>
    <div class="footer">Spriteboard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  return { dir, html, lang: normalizedLang, subject, text };
}

function buildEmailChangeCodeContent(
  lang: string,
  params: { code: string; expiresMinutes: number }
): EmailContentResult {
  const normalizedLang = normalizeEmailLanguage(lang, 'es');
  const dir = getEmailDirection(normalizedLang);
  const copy = MAIL_LOCALES[normalizedLang] || MAIL_LOCALES.es;
  const safeCode = escapeHtml(params.code);

  const subject = formatTemplate(copy.changeSubject, { code: params.code });
  const introHtml = formatTemplate(copy.changeIntro, { minutes: params.expiresMinutes });
  const text = formatTemplate(copy.changeText, {
    code: params.code,
    minutes: params.expiresMinutes,
  });

  const html = `
<!DOCTYPE html>
<html lang="${normalizedLang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; direction: ${dir}; }
    .card { background: #ffffff; max-width: 480px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; text-align: ${dir === 'rtl' ? 'right' : 'left'}; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 12px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 24px; }
    .code-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #111827; font-family: monospace; margin: 24px 0; direction: ltr; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${escapeHtml(copy.changeTitle)}</h1>
    <p class="subtitle">${introHtml}</p>
    <div class="code-box">${safeCode}</div>
    <p class="subtitle">${escapeHtml(copy.changeIgnore)}</p>
    <div class="footer">Spriteboard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  return { dir, html, lang: normalizedLang, subject, text };
}

export {
  buildEmailChangeCodeContent,
  buildPasswordResetEmailContent,
  buildVerificationEmailContent,
  getEmailDirection,
  normalizeEmailLanguage,
  resolveRequestLanguage
};

export type {
  EmailContentResult
};
