import React from 'react';
import { Modal } from './Modal';
import { LibraryProduct } from '../services/procurementLibrary';
import { ProductLibraryBrowser } from './ProductLibraryBrowser';
export function ProcurementLibrary({projectId,account,onClose,onChoose}:{projectId:string;account:string;onClose:()=>void;onChoose:(row:LibraryProduct)=>void}) {
 return <Modal panelClassName="vz-material-modal" isOpen followVisualViewport fixedContent animationClass="" maxWidth="max-w-3xl" onClose={onClose} title="Библиотека товаров"><ProductLibraryBrowser account={account} context={projectId} onChoose={onChoose} picker/></Modal>;
}