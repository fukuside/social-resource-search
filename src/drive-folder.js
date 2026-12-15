const productionFolderUrl = 'https://drive.google.com/drive/folders/1blm-UZNHp0XccNfVY19WOvM4omWwrEmr';

export const driveFolderUrl = import.meta.env.VITE_UPLOAD_FOLDER_URL
  || (!import.meta.env.VITE_GAS_URL ? productionFolderUrl : '');
