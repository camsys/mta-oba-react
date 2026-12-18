import ReactLeafletGoogleLayer from "react-leaflet-google-layer";
import {LayerGroup, MapContainer, Marker, useMap, useMapEvents, ZoomControl} from "react-leaflet";
import React, {useContext, useEffect, useRef, useState} from "react";
import {OBA} from "../../js/oba";
import log from 'loglevel';
import L, {LatLngBounds, LeafletMouseEvent, LeafletEventHandlerFnMap, Popup} from "leaflet";

import {useCardState, useRoutes, useStops} from "../util/CardStateComponent";
import {stopSortedFutureVehicleDataIdentifier, updatedTimeIdentifier,
    vehicleDataIdentifier, useVehicleState, 
    useVehicleApproachingStops} from "../util/VehicleStateComponent";
import {
    AgencyAndId,
    CardType,
    GeocodeMatch,
    MapRouteComponentInterface,
    MatchType,
    RouteMatch,
    EnhancedStopInterface,
    StopMatch,
    StopsObjectContainer,
    DetourStatus,
} from "../../js/updateState/DataModels";
import {useHighlight} from "../util/MapHighlightingStateComponent";
import {useLongPressSearch} from "../../js/handlers/LongPressSearchHandler";
import {useNavigation} from "../../js/updateState/NavigationEffect";
import { createRoutePolyline } from "../../utils/RoutePolylineFactory";
import { createStopMarker } from "../../utils/StopMarkerFactory";
import { createSearchedHereMarker } from "../../utils/SearchedHereFactory";
import { MapVehicleElements } from "./MapVehcleElements";
import { SelectedStopComponent} from "./SelectedStop";
import {SelectedVehicleComponent} from "./SelectedVehicleComponent";
import { isCenteredOn,setMapLatLngAndZoom } from "../../utils/mapZoom";
import { useMobileState } from "../util/MobileStateComponent";
import { useMapDisplayState } from "../util/MapDisplayStateComponent";

log.info("createRoutePolyline:", createRoutePolyline);
log.info("createStopMarker:", createStopMarker);
log.info("createSearchedHereMarker:", createSearchedHereMarker);


const SearchedHere = () :JSX.Element=>{
    const { state} = useCardState();
    const previousSearchedHereMarker = useRef<L.Marker|null>(null);
    const currentSearchedHereMarker = useRef<L.Marker|null>(null);
    let map = useMap()
    useEffect(() => {
        log.info("generating searched here marker")
        previousSearchedHereMarker.current = currentSearchedHereMarker.current
        state.currentCard.searchMatches.forEach(searchMatch=>{
            if(state.currentCard.type===CardType.GeocodeCard){
                const geocode = searchMatch as GeocodeMatch;
                currentSearchedHereMarker.current = createSearchedHereMarker([geocode.latitude, geocode.longitude])
                log.info("searched here marker created", currentSearchedHereMarker.current)
            }       
        })
        if(previousSearchedHereMarker.current){
            log.info("removing previous searched here marker from map", currentSearchedHereMarker.current)
            previousSearchedHereMarker.current.removeFrom(map)
        }
        if(currentSearchedHereMarker.current && state.currentCard.type===CardType.GeocodeCard){
            log.info("adding searched here marker to map", currentSearchedHereMarker.current)
            currentSearchedHereMarker.current.addTo(map)
            currentSearchedHereMarker.current.openPopup()
        }
        log.info("completed generating searched here marker")
    }, [state]);

    return (
        <React.Fragment>
        </React.Fragment>
    )
}


const RoutesAndStops = ()=>{
    log.info("generating RoutesAndStops")
    const stops = useStops();
    const routes = useRoutes();
    const { state} = useCardState();

    let mapRouteMarkers: Map<string, L.Polyline> = new Map();
    const mapStopComponents : React.MutableRefObject<Map<AgencyAndId, L.Marker>> = useRef(new Map());
    const mapStopComponentsToStopData : React.MutableRefObject<Map<L.Marker, EnhancedStopInterface>> = useRef(new Map());
    const lastUsedCard = useRef(state.currentCard);
    let stopsToDisplay: Map<AgencyAndId, L.Marker> = new Map();
    // let selectedStop: Map<string, L.Polyline> = new Map();
    const routeLayer = useRef<L.LayerGroup<L.Polyline>>(new L.LayerGroup());
    const stopLayer = useRef<L.LayerGroup<L.Marker>>(new L.LayerGroup());
    const selectedElementLayer = useRef<L.LayerGroup<L.Marker>>(new L.LayerGroup());
    routeLayer.current.id= "routeLayer";
    stopLayer.current.id = "stopLayer";
    selectedElementLayer.current.id = "selectedElementLayer";
    let {search} = useNavigation()
    let map = useMap()


    const popupOptions = useRef<L.PopupOptions>({
        className: "map-popup vehicle-popup",
        autoPan: false,
        keepInView: false,
        autoClose: false
    })

    const iconCache = useRef<Map<string, L.Icon>>(new Map());
    const createStopIcon = (stopDatum: EnhancedStopInterface):L.Icon => {
        const directionKey = stopDatum?.stopDirection || "unknown";

        let statusSuffix = "";
        if(stopDatum.detourStatus) {
            const status = stopDatum.detourStatus.toLowerCase();
            if(status === "detour") {
                // statusSuffix = "-detour";
            } else if(status === "removed") {
                statusSuffix = "-removed";
            }
        }

        const stopImageUrl = `img/stop/stop-${directionKey}${statusSuffix}.png`;
        if(iconCache.current.has(stopImageUrl)){
            return iconCache.current.get(stopImageUrl) as L.Icon
        }
        const icon = L.icon({
            iconUrl: stopImageUrl,
            className: "svg-icon",
            iconSize: [27, 27],
            iconAnchor: [13, 13],
            popupAnchor: [0, 0],
        });
        iconCache.current.set(stopImageUrl, icon)
        return icon
    }


    //methods

    const selectStop = (stop:EnhancedStopInterface) =>{
        search(stop.datumId)
    }

    const processRoute = (route : RouteMatch)=> {
        log.info("processing route for map: ", route)
        if(route){
            route.directions.forEach(dir => {
                // Use mapRouteComponentDataDict to process all detour statuses
                Object.entries(dir.mapRouteComponentDataDict).forEach(([status, components]) => {
                    components.forEach((datum:MapRouteComponentInterface) => {
                        mapRouteMarkers.set(datum.id,createRoutePolyline(datum))
                    })
                })
            })
            route.directions.forEach(dir => {
                dir.mapStopComponentData.forEach((stopInterface:EnhancedStopInterface) => {
                    let stopId = stopInterface.datumId;
                    let newStopMarker = createStopMarker(stopInterface,selectStop,popupOptions.current,createStopIcon(stopInterface),0,map)
                    if(!mapStopComponents.current.has(stopId) || mapStopComponentsToStopData.current.get(mapStopComponents.current.get(stopId) as L.Marker)?.detourStatus === DetourStatus.Removed){
                        mapStopComponents.current.set(stopId, newStopMarker);
                        mapStopComponentsToStopData.current.set(newStopMarker, stopInterface);
                        stopsToDisplay.set(stopId, newStopMarker);  
                    }
                })
            })
        }
    }

    const addStablePopups = () =>{
        try{
            log.info("opening popups for selected elements")
            selectedElementLayer.current.eachLayer((layer) => {
                if(layer instanceof L.Marker) {
                    layer.openPopup();
                }
            });
        } catch (e) {
            log.error("error adding stable popups",e)
        }
    }

    const clearAllLayers = () => {
        log.info("clearing all layers from map", map);

        let layers: L.Layer[] = [];
        routeLayer.current.eachLayer((layer) => {
            layers.push(layer); // Add the layer to the array for logging purposes
            if (layer instanceof L.Polyline || layer instanceof L.Marker) {
                layer.removeFrom(map);
            }
        });
        stopLayer.current.eachLayer((layer) => {
            layers.push(layer); // Add the layer to the array for logging purposes
            if (layer instanceof L.Polyline || layer instanceof L.Marker) {
                layer.removeFrom(map);
            }
        });
        selectedElementLayer.current.eachLayer((layer) => {
            layers.push(layer); // Add the layer to the array for logging purposes
            if (layer instanceof L.Polyline || layer instanceof L.Marker) {
                layer.removeFrom(map);
            }
        });
        
        log.info("cleared layers from map", layers);
        mapRouteMarkers.clear();
        stopsToDisplay.clear();
        // selectedStop.clear();
        mapStopComponents.current.clear();

        routeLayer.current.clearLayers();
        stopLayer.current.clearLayers();
        selectedElementLayer.current.clearLayers();
    }

    const handleCardChange =() =>{
        log.info("card changed, updating map",lastUsedCard.current,state.currentCard)
        lastUsedCard.current = state.currentCard;


        clearAllLayers()

        // add card level data
        // todo: break this out into a function
        state.currentCard.searchMatches.forEach(searchMatch=>{
            log.info("adding routes for:",searchMatch)
            if(state.currentCard.type===CardType.RouteCard){
                let route = searchMatch
                processRoute(route as RouteMatch)
            }
            else if(state.currentCard.type===CardType.VehicleCard){
                log.info("vehicle route works here");
                let route = searchMatch;
                processRoute(route as RouteMatch);
            }
            else if(state.currentCard.type===CardType.GeocodeCard) {
                log.info("adding geocode search match to map",state.currentCard,searchMatch)
                const geocodeSearchMatch = searchMatch as GeocodeMatch;
                geocodeSearchMatch.routeMatches.forEach(match => {
                    if(match.type === MatchType.RouteMatch){processRoute(match as RouteMatch);}
                    if(match.type === MatchType.StopMatch){
                        match.routeMatches.forEach(route => {
                            processRoute(route as RouteMatch);
                        })
                    }
                })
                let latlon: [number, number] = [geocodeSearchMatch.latitude, geocodeSearchMatch.longitude];
                if (latlon[0] !== null && latlon[1] !== null) {
                    let searchedHereMarker = createSearchedHereMarker(latlon);
                    searchedHereMarker.addTo(selectedElementLayer.current);
                }
                
            }
            else if(state.currentCard.type===CardType.StopCard) {
                searchMatch.routeMatches.forEach(route => {
                    processRoute(route as RouteMatch);
                })
                let stopId = state.currentCard.datumId;
                // selectedStop.set(stopId,mapStopComponents.current.get(stopId));
                mapStopComponents.current.get(stopId).setZIndexOffset(20);
                if(stopId!==null && typeof stopId !== 'undefined'){
                    stopsToDisplay.delete(stopId)
                }
            }
        })

        mapRouteMarkers.forEach((value, key) => {
            if (value !== null && value !== undefined) {
                routeLayer.current.addLayer(value);
            }
        });
        stopsToDisplay.forEach((value, key) => {
            if (value !== null && value !== undefined) {
                stopLayer.current.addLayer(value);
            }
        });
        // selectedStop.forEach((value, key) => {
        //     if (value !== null && value !== undefined) {
        //         selectedElementLayer.current.addLayer(value);
        //         value.openPopup();
        //     }
        // });
    }

    const checkForAndHandleCardChange = () => {
        if(lastUsedCard.current !== state.currentCard){
            handleCardChange();
        }
    }


    



    log.info("map route components before", mapRouteMarkers);
    log.info("map stop components before", mapStopComponents.current);
    
    checkForAndHandleCardChange()

    useEffect(() => {
        log.info("map render counter changed, updating map layers",state.renderCounter)
        routeLayer.current.addTo(map);
        selectedElementLayer.current.addTo(map);

        handleCardChange()
        addStablePopups();
        log.info("map route elements layer group ref",routeLayer,routeLayer.current.getLayers().length)
        log.info("map stop elements layer group ref",stopLayer.current.getLayers().length)
    },[state.renderCounter])


    const lastZoomWasBelowThreshold = useRef(map.getZoom());
    useMapEvents(
        {
            zoom() {
                if(routeLayer.current!==null){
                    routeLayer.current.removeFrom(map)
                }
                checkForAndHandleCardChange()

            },
            zoomend() {
                checkForAndHandleCardChange()
                if(routeLayer.current!==null) {
                    routeLayer.current.addTo(map)
                }
                if (map.getZoom()<15.1) {
                    stopLayer.current?.removeFrom(map);
                } else {
                    stopLayer.current?.addTo(map);
                }
    
                log.info("map route elements layer group ref",routeLayer.current,routeLayer.current.getLayers().length)
                log.info("map stop elements layer group ref",stopLayer.current.getLayers().length)
                let mapWidth=map.getBounds().getEast()-map.getBounds().getWest();
                let mapHeight=map.getBounds().getNorth()-map.getBounds().getSouth();
                log.info("map width and height",mapWidth,mapHeight)
            }
        }
    )
}

const Highlighted = () =>{
    let {getHighlightedId} = useHighlight()
    let highlightedId = getHighlightedId()
    let {state} = useCardState();
    let highlightedComponents = useRef(new Map());

    const stops = useStops()
    const routes = useRoutes()
    const map = useMap()

    
    const popupOptions = useRef<L.PopupOptions>({
        className: "map-popup vehicle-popup",
        autoPan: false,
        keepInView: false,
        autoClose: false
    })

    const iconCache = useRef<Map<string, L.Icon>>(new Map());
    const createStopIcon = (stopDatum: EnhancedStopInterface):L.Icon => {
        const directionKey = stopDatum?.stopDirection || "unknown";
        let zIndexOverride = 20;
        const stopImageUrl = `img/stop/stop-${directionKey}-active.png`;
        if(iconCache.current.has(stopImageUrl)){
            return iconCache.current.get(stopImageUrl) as L.Icon
        }
        const icon = L.icon({
            iconUrl: stopImageUrl,
            className: "svg-icon",
            iconSize: [40, 40],
            iconAnchor: [20, 20],
            popupAnchor: [0, 0],
        });
        iconCache.current.set(stopImageUrl, icon)
        return icon
    }

    log.info("highlight component loaded",highlightedId,routes.current,stops.current)



    useEffect(() => {
        log.info("clearing previous highlighted components from map",highlightedComponents.current)
        highlightedComponents.current.forEach((value, key) => {
            if (value !== null && value !== undefined) {
                value.removeFrom(map);
            }
        });
        highlightedComponents.current.clear();
        log.info("cleared previous highlighted components from map",highlightedComponents.current)


        log.info("generating highlighted component",highlightedId,routes.current,stops.current)

        let probablyAgencyAndId: AgencyAndId | null = highlightedId;
        const indexable = typeof probablyAgencyAndId === 'string' ? probablyAgencyAndId : probablyAgencyAndId?.toString() ?? '';
        
        let stopDatum = stops.current[indexable]
        if(stopDatum!==null && typeof stopDatum !=='undefined'){
            highlightedComponents.current.set(stopDatum.id,createStopMarker(stopDatum,()=>{},popupOptions.current,createStopIcon(stopDatum),20,map))
        }
        let routeDatum = routes.current[indexable]
        if(routeDatum!==null && typeof routeDatum !=='undefined'){
            routeDatum.directions.forEach(dir => {
                dir.mapRouteComponentData.forEach((datum:MapRouteComponentInterface) => {
                    highlightedComponents.current.set(datum.id,createRoutePolyline(datum,true))
                })
            })
        }

        log.info("adding highlighted components to map",highlightedComponents.current)
        highlightedComponents.current.forEach((value, key) => {
            if (value !== null && value !== undefined) {
                value.addTo(map);
            }
        });
    }
    , [highlightedId])

    useEffect(() => {
        log.info("state updated, clearing previous highlighted components from map",highlightedComponents.current)
        highlightedComponents.current.forEach((value, key) => {
            if (value !== null && value !== undefined) {
                value.removeFrom(map);
            }
        });
        highlightedComponents.current.clear();
        log.info("state updated, cleared previous highlighted components from map",highlightedComponents.current)
    }, [state.renderCounter])


    useMapEvents(
        {
            zoom() {
                highlightedComponents.current.forEach((value, key) => {
                    if (value !== null && value !== undefined) {
                        value.removeFrom(map);
                    }
                });
            },
            zoomend() {
                highlightedComponents.current.forEach((value, key) => {
                    if (value !== null && value !== undefined) {
                        value.addTo(map);
                    }
                }
                );
            }
        }
    )
        

}


const setMapBounds = (map: L.Map, bounds: LatLngBounds):void =>{
    map.flyToBounds(bounds)
}

const getBoundsForRoute = (routes:RouteMatch[])=> {
    let collectedPoints = []
    let routeDirections = routes.map(route => route.directions).flat();
    log.info("getting bounds for route",routes,routeDirections)
    routeDirections.forEach(dir=> {
        dir.mapRouteComponentData.forEach(routeDir=>{
            if (typeof routeDir.points !== 'undefined') {
                let coordinates = routeDir.points;
                for (let k=0; k < coordinates.length; k++) {
                    let coordinate = coordinates[k];
                    collectedPoints.push(coordinate);
                }
            }
        })
    });
    let newBounds = L.latLngBounds(collectedPoints);
    log.info("made newbounds",newBounds)
    return newBounds
}


const HandleMapBoundsAndZoom = ({userHasAdjustedMapOffMainElement}: {userHasAdjustedMapOffMainElement: React.MutableRefObject<boolean>}) : void=>{
    const { state} = useCardState();
    const { vehicleState} = useVehicleState();
    const map = useMap()
    const firstNonHomeZoomCompleted = useRef(false)
    const { isMobile } = useMobileState();
    const lastCard = useRef(state.currentCard)

    const doZoom = ()=>{
        let [lat, long] = [null as number | null,null as number | null]
        let zoom = null
        let override = false

        log.info("card type is",state.currentCard.type)

        if(lastCard.current === state.currentCard
            && userHasAdjustedMapOffMainElement.current
        ){
            log.info("card has not changed, and user has moved screen off of selected element, not zooming")
            return
        }

        if(isMobile){
            override = true;
        }
    
        if(state.currentCard.type===CardType.RouteCard){
            log.info("zooming for route card",state.currentCard.searchMatches)
            setMapBounds(map,getBoundsForRoute(state.currentCard.searchMatches as RouteMatch[]))
            if(!firstNonHomeZoomCompleted.current){
                firstNonHomeZoomCompleted.current = true
            }
            return
        }
        else if(state.currentCard.type===CardType.GeocodeCard) {
            log.info("assessing zooming for geocode card",state.currentCard.searchMatches)
            state.currentCard.searchMatches.forEach(searchMatch=>{
                [lat, long] = [(searchMatch as GeocodeMatch).latitude,(searchMatch as GeocodeMatch).longitude];
                zoom = 16;
                if(!firstNonHomeZoomCompleted.current){
                    log.info("first zoom completed")
                    firstNonHomeZoomCompleted.current = true
                }
            })

        }
        else if(state.currentCard.type===CardType.StopCard) {
            state.currentCard.searchMatches.forEach(searchMatch=>{
                [lat, long] = [(searchMatch as StopMatch).latitude, (searchMatch as StopMatch).longitude];
                zoom = 16;
                if(!firstNonHomeZoomCompleted.current){
                    log.info("first zoom completed")
                    firstNonHomeZoomCompleted.current = true
                }
            })
        }
        else if(state.currentCard.type===CardType.VehicleCard) {
            let vehicleId = state.currentCard.vehicleId;
            let routeId = state.currentCard.routeIdList.values().next().value.id;
            log.info("zooming for vehicle card",vehicleId,routeId+vehicleDataIdentifier,vehicleState)
            if(!vehicleState[routeId+vehicleDataIdentifier]){
                log.info("vehicle state not found for routeId",vehicleState,routeId+vehicleDataIdentifier)
                return
            }
            if(!vehicleState[routeId+vehicleDataIdentifier].get(vehicleId)){
                log.info("vehicle not found in vehicle state, returning",vehicleState[routeId+vehicleDataIdentifier],vehicleId)
                return
            }
            [lat, long] = vehicleState[routeId+vehicleDataIdentifier].get(vehicleId).longLat;
            log.info("vehicle lat long",lat,long)
            // [lat, long] = state.currentCard.longlat;
            zoom = 16;
        }
        if(state.currentCard.type===CardType.HomeCard)
            {
                [lat, long] = OBA.Config.defaultMapCenter;
                zoom = 11;
                override = true;
            }
        lastCard.current = state.currentCard

        setMapLatLngAndZoom(map,lat,long,zoom,override)
    }
    
    useEffect(() => {
        log.info("handling map bounds and zoom for card",state.currentCard)
        doZoom()
    }, [state.renderCounter])


    useEffect(() => {
        log.info("handling map bounds and zoom for vehicle update, vehicle state changed",vehicleState,"firstNonHomeZoomCompleted",firstNonHomeZoomCompleted.current)
        if(!firstNonHomeZoomCompleted.current){
            log.info("first zoom not completed, doing zoom, vehicle state",vehicleState)
            doZoom()
        }
    }, [vehicleState])
    log.info("map bounds and zoom handler loaded",state.currentCard,vehicleState)
}

const MapEvents = ({userHasAdjustedMapOffMainElement, selectedElementLocation}: {userHasAdjustedMapOffMainElement: React.MutableRefObject<boolean>, selectedElementLocation: React.MutableRefObject<{lat:number, lng:number}|null>}) :boolean=> {
    log.info("generating map events")
    const openPopups = useRef<L.Popup[]>([]);



    useMapEvents({

        moveend: (e) => {
            if (e.originalEvent) {
                // User manually panned or zoomed
                log.info("User moved the map");
                if(selectedElementLocation.current){
                    log.info("checking if map is centered on selected element after user moved the map, selectedElementLocation",selectedElementLocation.current)
                    if(!isCenteredOn(map, selectedElementLocation.current?.lat, selectedElementLocation.current?.lng, map.getZoom())){
                        log.info("User moved the map off of selected element, setting flag to true")
                        userHasAdjustedMapOffMainElement.current = true;
                    } else {
                        log.info("User moved the map but map is still centered on selected element")
                        userHasAdjustedMapOffMainElement.current = false;
                    }
                }
            }
        },
        dragend: () => {
            // User specifically started a drag action
            log.info("User is dragging");
            if(!selectedElementLocation.current){
                log.info("no selectedElementLocation, not setting userHasAdjustedMapOffMainElement to true")
                return
            }
            log.info("checking if map is centered on selected element after user started dragging the map, selectedElementLocation",selectedElementLocation.current)
            if(!isCenteredOn(map, selectedElementLocation.current?.lat, selectedElementLocation.current?.lng, map.getZoom())){
                log.info("User started dragging the map off of selected element, setting flag to true")
                userHasAdjustedMapOffMainElement.current = true;
            } else {
                log.info("User started dragging but map is still centered on selected element")
                userHasAdjustedMapOffMainElement.current = false;
            }
        },

        popupopen(e) {
            log.info("popup opened", e.popup);

            const popupContent = e.popup.getElement();
            log.info("popup opened", popupContent);
            if (popupContent) {
                popupContent.addEventListener('click', function (event) {
                    if (event.target && (event.target as HTMLElement).matches('.close-map')) {
                        // log.info('boop popup button clicked');
                        var mapWrap = document.querySelector('#map-wrap');
                        var mapToggle = document.querySelector('#map-toggle');
                        if (mapWrap && mapToggle) {
                        // log.info('boop map close');
                        mapWrap.classList.remove('open');
                        mapToggle.setAttribute('aria-expanded', 'false');
                        mapToggle.setAttribute('aria-label', 'Toggle Map Visibility (currently hidden)');
                        mapToggle.setAttribute('aria-pressed', 'false');
                        }
                    } 
                });
            }
            
            const isSearchHere = popupContent?.classList.contains("search-here-popup");
            log.info("popup opened", e.popup,"is search here popup", isSearchHere);
            if(!isSearchHere){
                openPopups.current.forEach((popup) => {
                    if (popup !== e.popup) {
                        popup.close();
                    }
                });
            } 
            openPopups.current.push(e.popup);
        }

        // popupclose(e) {}
        
        // click() {},
        // zoomend() {}
    });

    let map = useMap()
    useEffect(() => {
        log.info("map loaded")
        
        map.options.closePopupOnClick = false;
    }, []);

    useEffect(() => {
        if (!map) return;
      
        map.whenReady(() => {
            map.invalidateSize();
        });
      }, [map]);

    return false;


};


export function RightClickSearchButton() {
    const map = useMap();
    const { search } = useNavigation();
    const popupRef = useRef<Popup | null>(null);
  
    const handleContextMenu = (e: LeafletMouseEvent) => {
        e.originalEvent.preventDefault();

        const latlng = e.latlng;

        const searchHereButton = document.createElement("button");
        searchHereButton.className = "button search-here"
        searchHereButton.innerText = "Search Here";

        searchHereButton.addEventListener("click", () => {
        search(latlng.lat.toFixed(6) + "," + latlng.lng.toFixed(6));
        popupRef.current?.remove();
        });

        // Clean up any existing popup
        popupRef.current?.remove();

        const popup = L.popup({closeButton: false, className: "search-here-popup no-close-button-popup"})
        .setLatLng(latlng)
        .setContent(searchHereButton)
        .openOn(map);
        


        popupRef.current = popup;
    };

    useLongPressSearch({onLongPress : handleContextMenu});
  
    useEffect(() => {
        const events: Partial<LeafletEventHandlerFnMap> = {
            mousedown: closePopup,
            touchstart: closePopup,
        };
        map.on(events);
        map.on("contextmenu", handleContextMenu);

        return () => {
            map.off(events);
            map.off("contextmenu", handleContextMenu);
            popupRef.current?.remove();
        };
    }, [map]);

    const closePopup = () => {
        popupRef.current?.remove();
    }

    const events: Partial<LeafletEventHandlerFnMap> = {
        mousedown: closePopup,
        touchstart: closePopup,
    };
  
    return null;
  }


const GoogleLayer = (): JSX.Element => {
    const { mapIsOpen } = useMapDisplayState();
    const [hasBeenActivated, setHasBeenActivated] = useState(false);

    if (mapIsOpen && !hasBeenActivated) {
        setHasBeenActivated(true);
    }


    if (!hasBeenActivated) {
        return <></>;
    }

    return (
        <div style={{ 
            transition: 'opacity 0.5s ease-in-out', 
            opacity: mapIsOpen ? 1 : 0,
            pointerEvents: mapIsOpen ? 'auto' : 'none'
        }}>
            <ReactLeafletGoogleLayer
                apiKey="AIzaSyA-PBbsL_sXOTfo2KbkVx8XkEfcIe48xzw"
                type={'roadmap'}
                styles={OBA.Config.mutedTransitStylesArray}
            />
        </div>
    );
};


export const MapComponent = () :JSX.Element => {
    log.info("generating map")

    let startingMapCenter = OBA.Config.defaultMapCenter;
    let startingZoom = 11;
    let userHasAdjustedMapOffMainElement = useRef(false);
    let selectedElementLocation = useRef<{lat:number, lng:number}|null>({lat: startingMapCenter[0], lng: startingMapCenter[1]});
    log.info("MapComponent selectedElementLocation",selectedElementLocation)

    return (
        <React.Fragment>
            <MapContainer
                center={startingMapCenter}
                zoom={startingZoom}
                scrollWheelZoom={true}
                tabIndex={-1}
                id="map"
                zoomControl={false}
                style={{backgroundColor: "#f3f3f3"}}
            >
                <GoogleLayer/>
                <MapEvents userHasAdjustedMapOffMainElement={userHasAdjustedMapOffMainElement} selectedElementLocation={selectedElementLocation}/>
                <RoutesAndStops/>
                <Highlighted/>
                <MapVehicleElements/>
                <HandleMapBoundsAndZoom userHasAdjustedMapOffMainElement={userHasAdjustedMapOffMainElement}/>
                <SearchedHere/>
                <SelectedStopComponent selectedElementLocation={selectedElementLocation}/>
                <SelectedVehicleComponent userHasAdjustedMapOffMainElement={userHasAdjustedMapOffMainElement} selectedElementLocation={selectedElementLocation}/>
                <RightClickSearchButton/>
                <ZoomControl position="bottomright" />
                {/*<HandleMapForVehiclesBoundsAndZoom/>*/}
            </MapContainer>
        </React.Fragment>
    );
};

// export default MapComponent;